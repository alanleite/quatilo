import { constants } from "node:fs";
import {
  chmod,
  lstat,
  mkdir,
  mkdtemp,
  open,
  rename,
  rm,
} from "node:fs/promises";
import { dirname, join } from "node:path";
import {
  attestationRef,
  createArchiveReader,
  fingerprint,
  isReleasePlatform,
  readRelease,
  releasePrograms,
  schemaFiles,
} from "@quatilo/release-schema";
import type { ReleaseStager, ReleaseVerifier } from "../ports";
import { privateRoot, syncDirectory } from "./private-root";
import { createVersionIdentity } from "./version-identity";

export function createReleaseStager(verifier?: ReleaseVerifier): ReleaseStager {
  return {
    async stage(input) {
      const refused = (reason: string) =>
        ({ kind: "refused", reason }) as const;
      if (typeof input !== "object" || input === null)
        return refused("invalid release input");
      const {
        root: inputRoot,
        repository,
        commit,
        platform,
        archive: inputArchive,
      } = input;
      if (
        !ArrayBuffer.isView(input.index) ||
        input.index.BYTES_PER_ELEMENT !== 1 ||
        input.index.byteLength > 1024 * 1024 ||
        !ArrayBuffer.isView(input.evidence) ||
        input.evidence.BYTES_PER_ELEMENT !== 1 ||
        input.evidence.byteLength > 8 * 1024 * 1024 ||
        !ArrayBuffer.isView(inputArchive) ||
        inputArchive.BYTES_PER_ELEMENT !== 1 ||
        inputArchive.byteLength > 1040 * 1024 * 1024 ||
        typeof inputRoot !== "string" ||
        typeof repository !== "string" ||
        typeof commit !== "string" ||
        !/^[0-9a-f]{40}$/.test(commit)
      )
        return refused("invalid release input");
      let index: Uint8Array;
      let evidence: Uint8Array;
      let archiveBytes = inputArchive;
      const signer = input.signingRepository ?? repository;
      if (
        typeof signer !== "string" ||
        signer.toLowerCase() !== repository.toLowerCase()
      )
        return refused(
          "release attestation repository differs from the configured source",
        );
      try {
        index = new Uint8Array(input.index);
        evidence = new Uint8Array(input.evidence);
      } catch {
        return refused("invalid release input");
      }
      let raw: unknown;
      try {
        raw = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(index),
        );
      } catch {
        raw = null;
      }
      const release = readRelease(raw);
      const ref = attestationRef(
        release.kind === "release" ? release.value.version : undefined,
      );
      try {
        if (input.requireAttestation && !evidence.length)
          return refused("release.evidence is required for GitHub provenance");
        if (input.requireAttestation || evidence.length) {
          archiveBytes = new Uint8Array(inputArchive);
          if (
            !verifier ||
            (await verifier.verify({
              artifact: new Uint8Array(index),
              evidence: new Uint8Array(evidence),
              repository: signer,
              commit,
              ref,
            })) !== "verified"
          )
            return refused(
              "release attestation verification failed for release.json; check GitHub CLI and publisher provenance",
            );
          if (
            (await verifier.verify({
              artifact: archiveBytes,
              evidence: new Uint8Array(evidence),
              repository: signer,
              commit,
              ref,
            })) !== "verified"
          )
            return refused(
              "release attestation verification failed for the platform bundle",
            );
        }
      } catch {
        return refused("release attestation verification failed");
      }
      if (
        release.kind !== "release" ||
        release.value.commit !== commit ||
        !isReleasePlatform(platform)
      )
        return refused("release index is invalid");
      const bundle = release.value.bundles[platform];
      if (!bundle) return refused(`release has no ${platform} bundle`);
      const archive = await createArchiveReader()
        .read(archiveBytes, bundle.manifest, bundle.digest)
        .catch(() => ({ kind: "invalid" }) as const);
      if (archive.kind !== "files")
        return refused("release archive is invalid");
      if (
        [...archive.files.keys()].some(
          (name) => name === ".quatilo" || name.startsWith(".quatilo/"),
        )
      )
        return refused("release archive uses a reserved path");
      if (schemaFiles.some((file) => !archive.files.has(file)))
        return refused("release schema files are missing");
      let schema: string;
      try {
        schema = fingerprint(
          schemaFiles.map((file) => ({
            file,
            text: new TextDecoder().decode(archive.files.get(file)),
          })),
        );
      } catch {
        return refused("release schema fingerprint is invalid");
      }
      if (schema !== bundle.manifest.schema)
        return refused("release schema fingerprint is invalid");
      const root = await privateRoot(inputRoot);
      if (root === null) return refused("release directory is not private");
      const indexDigest = new Bun.CryptoHasher("sha256")
        .update(index)
        .digest("hex");
      const target = join(root, `${commit}-${indexDigest}`);
      let folder: string | null = null;
      try {
        const exists = await lstat(target).catch(
          (error: NodeJS.ErrnoException) => {
            if (error.code === "ENOENT") return null;
            throw error;
          },
        );
        if (exists) {
          const installedIndex = Bun.file(
            join(target, ".quatilo/release.json"),
          );
          if (
            !exists.isDirectory() ||
            !(await installedIndex.exists()) ||
            installedIndex.size !== index.length ||
            !Buffer.from(index).equals(
              Buffer.from(await installedIndex.bytes()),
            ) ||
            !(await createVersionIdentity({
              versions: root,
              platform,
            })(target))
          )
            return refused("existing version files cannot be verified");
          return { kind: "staged", folder: target, schema, commit };
        }
        folder = await mkdtemp(join(root, ".stage-"));
        const directories = new Set([folder]);
        for (const [name, bytes] of [
          ...archive.files,
          [".quatilo/release.json", index] as const,
          [".quatilo/release.evidence", evidence] as const,
        ]) {
          const path = join(folder, name);
          await mkdir(dirname(path), { recursive: true, mode: 0o700 });
          for (
            let current = dirname(path);
            current !== folder;
            current = dirname(current)
          )
            directories.add(current);
          const mode = (releasePrograms as readonly string[]).includes(name)
            ? 0o500
            : 0o400;
          const file = await open(
            path,
            constants.O_WRONLY |
              constants.O_CREAT |
              constants.O_EXCL |
              constants.O_NOFOLLOW,
            mode,
          );
          try {
            await file.writeFile(bytes);
            await file.chmod(mode);
            await file.sync();
          } finally {
            await file.close();
          }
        }
        await chmod(folder, 0o700);
        for (const directory of [...directories].toSorted(
          (a, b) => b.length - a.length,
        ))
          await syncDirectory(directory);
        await rename(folder, target);
        await syncDirectory(root);
        return {
          kind: "staged",
          folder: target,
          schema: bundle.manifest.schema,
          commit: release.value.commit,
        };
      } catch {
        if (folder !== null) {
          try {
            await rm(folder, { recursive: true, force: true });
          } catch {
            return refused("release staging and cleanup failed");
          }
        }
        return refused("release staging failed");
      }
    },
  };
}

import { afterAll, expect, test } from "bun:test";
import {
  chmod,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  fingerprint,
  releasePrograms,
  schemaFiles,
} from "@quatilo/release-schema";
import { createReleaseStager } from "../../src/adapters/release-stager";
import { createVersionIdentity } from "../../src/adapters/version-identity";
import { releaseStagerContract } from "../../src/testing/release-stager.contract";

const folders: string[] = [];
afterAll(async () => {
  for (const folder of folders)
    await rm(folder, { recursive: true, force: true });
});

async function setup() {
  const root = await mkdtemp(join(tmpdir(), "quatilo-stage-"));
  folders.push(root);
  const files = Object.fromEntries(
    [...releasePrograms, ...schemaFiles].map((name) => [name, name]),
  );
  const archive = await new Bun.Archive(files, { compress: "gzip" }).bytes();
  const digest = `sha256:${new Bun.CryptoHasher("sha256").update(archive).digest("hex")}`;
  const schema = fingerprint(schemaFiles.map((file) => ({ file, text: file })));
  const commit = "a".repeat(40);
  const timestamp = "2026-12-11T12:00:00Z";
  const hashes = Object.fromEntries(
    Object.entries(files).map(([name, text]) => [
      name,
      `sha256:${new Bun.CryptoHasher("sha256").update(text).digest("hex")}`,
    ]),
  );
  const bundle = (platform: "darwin-arm64" | "linux-x64") => ({
    archive: `quatilo-${platform}.tar.gz`,
    digest,
    manifest: { commit, timestamp, platform, schema, files: hashes },
  });
  const index = new TextEncoder().encode(
    JSON.stringify({
      commit,
      timestamp,
      bundles: {
        "darwin-arm64": bundle("darwin-arm64"),
        "linux-x64": bundle("linux-x64"),
      },
    }),
  );
  const evidence = new Uint8Array([42]);
  const same = (a: Uint8Array, b: Uint8Array) =>
    a.length === b.length && a.every((value, i) => value === b[i]);
  const stager = createReleaseStager({
    verify: async (proof) =>
      (same(proof.artifact, index) || same(proof.artifact, archive)) &&
      same(proof.evidence, evidence) &&
      proof.repository === "example/repository" &&
      proof.commit === commit &&
      proof.ref === "refs/heads/main"
        ? "verified"
        : "refused",
  });
  return {
    stager,
    input: {
      root,
      index,
      evidence,
      requireAttestation: true,
      archive,
      repository: "example/repository",
      commit,
      platform: "linux-x64" as const,
    },
    schema,
    read: async (folder: string, file: string) => {
      try {
        return await readFile(join(folder, file), "utf8");
      } catch {
        return null;
      }
    },
    entries: async () => (await readdir(root)).toSorted(),
  };
}

releaseStagerContract("disk", setup);

test("an installed release retains verifiable identity and rejects changed SQL", async () => {
  const fixture = await setup();
  const staged = await fixture.stager.stage(fixture.input);
  if (staged.kind !== "staged") throw new Error(staged.reason);
  const identity = createVersionIdentity({
    versions: fixture.input.root,
    platform: "linux-x64",
  });
  expect(await identity(staged.folder)).toEqual({
    path: staged.folder,
    schema: fixture.schema,
    commit: fixture.input.commit,
    version: null,
    timestamp: "2026-12-11T12:00:00Z",
  });
  const sql = join(staged.folder, schemaFiles[0]);
  await chmod(sql, 0o600);
  await writeFile(sql, "changed");
  expect(await identity(staged.folder)).toBeNull();
});

test("a stable index is verified against its version tag and keeps its version", async () => {
  const fixture = await setup();
  const index = JSON.parse(new TextDecoder().decode(fixture.input.index));
  index.version = "v0.1.0";
  for (const platform of ["darwin-arm64", "linux-x64"])
    index.bundles[platform].manifest = {
      version: "v0.1.0",
      ...index.bundles[platform].manifest,
    };
  const refs: string[] = [];
  const stager = createReleaseStager({
    verify: async ({ ref }) => {
      refs.push(ref);
      return "verified";
    },
  });
  const staged = await stager.stage({
    ...fixture.input,
    index: new TextEncoder().encode(JSON.stringify(index)),
  });
  if (staged.kind !== "staged") throw new Error(staged.reason);
  expect(refs).toEqual(["refs/tags/v0.1.0", "refs/tags/v0.1.0"]);
  expect(
    await createVersionIdentity({
      versions: fixture.input.root,
      platform: "linux-x64",
    })(staged.folder),
  ).toMatchObject({ version: "v0.1.0", timestamp: "2026-12-11T12:00:00Z" });
});

test("staging refuses a signed index whose schema disagrees with its SQL", async () => {
  const fixture = await setup();
  const index = JSON.parse(new TextDecoder().decode(fixture.input.index));
  for (const platform of ["darwin-arm64", "linux-x64"])
    index.bundles[platform].manifest.schema = `sha256:${"f".repeat(64)}`;
  const stager = createReleaseStager({ verify: async () => "verified" });
  const result = await stager.stage({
    ...fixture.input,
    index: new TextEncoder().encode(JSON.stringify(index)),
  });
  expect(result).toEqual({
    kind: "refused",
    reason: "release schema fingerprint is invalid",
  });
  expect(await fixture.entries()).toEqual([]);
});

test("staging parses the same index bytes that were verified", async () => {
  const fixture = await setup();
  const original = fixture.input.index.slice();
  const stager = createReleaseStager({
    verify: async ({ artifact }) => {
      if (artifact.length === original.length) artifact.fill(0);
      return "verified";
    },
  });
  expect((await stager.stage(fixture.input)).kind).toBe("staged");
  expect(fixture.input.index).toEqual(original);
});

test("staging snapshots index bytes before an asynchronous verification", async () => {
  const fixture = await setup();
  const original = fixture.input.index.slice();
  let resume!: () => void;
  const gate = new Promise<void>((done) => {
    resume = done;
  });
  const stager = createReleaseStager({
    verify: async ({ artifact }) => {
      await gate;
      return Buffer.from(artifact).equals(Buffer.from(original)) ||
        Buffer.from(artifact).equals(Buffer.from(fixture.input.archive))
        ? "verified"
        : "refused";
    },
  });
  const pending = stager.stage(fixture.input);
  fixture.input.index.fill(0);
  resume();
  expect((await pending).kind).toBe("staged");
});

test("public staging refuses missing proof and proof of only the index", async () => {
  const fixture = await setup();
  const input = { ...fixture.input, requireAttestation: true };
  const stager = createReleaseStager({
    verify: async ({ artifact }) =>
      Buffer.from(artifact).equals(Buffer.from(input.index))
        ? "verified"
        : "refused",
  });
  expect(await stager.stage({ ...input, evidence: new Uint8Array() })).toEqual({
    kind: "refused",
    reason: "release.evidence is required for GitHub provenance",
  });
  expect(await stager.stage(input)).toEqual({
    kind: "refused",
    reason: "release attestation verification failed for the platform bundle",
  });
  expect(await fixture.entries()).toEqual([]);
});

test("staging keeps the original installation while verification is pending", async () => {
  const fixture = await setup();
  const other = await mkdtemp(join(tmpdir(), "quatilo-stage-other-"));
  folders.push(other);
  const input = { ...fixture.input };
  let resume!: () => void;
  const gate = new Promise<void>((done) => {
    resume = done;
  });
  const stager = createReleaseStager({
    verify: async () => {
      await gate;
      return "verified";
    },
  });
  const pending = stager.stage(input);
  input.root = other;
  resume();
  const result = await pending;
  expect(result.kind).toBe("staged");
  if (result.kind === "staged")
    expect(
      result.folder.startsWith(`${await realpath(fixture.input.root)}/`),
    ).toBe(true);
  expect(await readdir(other)).toEqual([]);
});

test("staging requires a private directory and writes private files", async () => {
  const fixture = await setup();
  try {
    await chmod(fixture.input.root, 0o755);
    expect(await fixture.stager.stage(fixture.input)).toEqual({
      kind: "refused",
      reason: "release directory is not private",
    });
    expect(await fixture.entries()).toEqual([]);
  } finally {
    await chmod(fixture.input.root, 0o700);
  }
  const result = await fixture.stager.stage(fixture.input);
  expect(result.kind).toBe("staged");
  if (result.kind !== "staged") return;
  expect((await stat(result.folder)).mode & 0o777).toBe(0o700);
  expect((await stat(join(result.folder, "runner"))).mode & 0o777).toBe(0o500);
  expect(
    (await stat(join(result.folder, ".quatilo/release.json"))).mode & 0o777,
  ).toBe(0o400);
  expect(
    new Uint8Array(
      await Bun.file(
        join(result.folder, ".quatilo/release.json"),
      ).arrayBuffer(),
    ),
  ).toEqual(fixture.input.index);
  expect(
    new Uint8Array(
      await Bun.file(
        join(result.folder, ".quatilo/release.evidence"),
      ).arrayBuffer(),
    ),
  ).toEqual(fixture.input.evidence);
  expect((await stat(join(result.folder, schemaFiles[0]))).mode & 0o777).toBe(
    0o400,
  );
});

test("a conflicting signed path fails and removes the incomplete stage", async () => {
  const fixture = await setup();
  const files: Record<string, string> = Object.fromEntries(
    [...releasePrograms, ...schemaFiles].map((name) => [name, name]),
  );
  files.apps = "conflict";
  const archive = await new Bun.Archive(files, { compress: "gzip" }).bytes();
  const digest = `sha256:${new Bun.CryptoHasher("sha256").update(archive).digest("hex")}`;
  const index = JSON.parse(new TextDecoder().decode(fixture.input.index));
  for (const platform of ["darwin-arm64", "linux-x64"]) {
    index.bundles[platform].digest = digest;
    index.bundles[platform].manifest.files.apps =
      `sha256:${new Bun.CryptoHasher("sha256").update("conflict").digest("hex")}`;
  }
  const stager = createReleaseStager({ verify: async () => "verified" });
  expect(
    await stager.stage({
      ...fixture.input,
      index: new TextEncoder().encode(JSON.stringify(index)),
      archive,
    }),
  ).toEqual({ kind: "refused", reason: "release staging failed" });
  expect(await fixture.entries()).toEqual([]);
});

test("archive entries cannot replace the retained verification evidence", async () => {
  const fixture = await setup();
  const files: Record<string, string> = Object.fromEntries(
    [...releasePrograms, ...schemaFiles].map((name) => [name, name]),
  );
  files[".quatilo/release.evidence"] = "forged";
  const archive = await new Bun.Archive(files, { compress: "gzip" }).bytes();
  const digest = `sha256:${new Bun.CryptoHasher("sha256").update(archive).digest("hex")}`;
  const index = JSON.parse(new TextDecoder().decode(fixture.input.index));
  for (const platform of ["darwin-arm64", "linux-x64"]) {
    index.bundles[platform].digest = digest;
    index.bundles[platform].manifest.files[".quatilo/release.evidence"] =
      `sha256:${new Bun.CryptoHasher("sha256").update("forged").digest("hex")}`;
  }
  const stager = createReleaseStager({ verify: async () => "verified" });
  expect(
    await stager.stage({
      ...fixture.input,
      index: new TextEncoder().encode(JSON.stringify(index)),
      archive,
    }),
  ).toEqual({
    kind: "refused",
    reason: "release archive uses a reserved path",
  });
  expect(await fixture.entries()).toEqual([]);
});

import { constants } from "node:fs";
import { open, realpath } from "node:fs/promises";
import { dirname, isAbsolute, join, relative } from "node:path";
import {
  maximumFileBytes,
  type Platform,
  readRelease,
} from "@quatilo/release-schema";
import type { InstalledVersion } from "../domain/release";
import type { ReleasePoint } from "../domain/version";
import { privateRoot } from "./private-root";

export async function readReleaseFile(
  root: string,
  name: string,
  limit: number,
): Promise<Uint8Array | null> {
  try {
    const path = join(root, name);
    if ((await realpath(path)) !== path) return null;
    const within = relative(root, path);
    if (
      !within ||
      within === ".." ||
      within.startsWith("../") ||
      isAbsolute(within)
    )
      return null;
    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const before = await file.stat({ bigint: true });
      if (!before.isFile() || before.size > BigInt(limit)) return null;
      const bytes = new Uint8Array(Number(before.size));
      let offset = 0;
      while (offset < bytes.length) {
        const part = await file.read(
          bytes,
          offset,
          bytes.length - offset,
          offset,
        );
        if (part.bytesRead === 0) return null;
        offset += part.bytesRead;
      }
      const extra = new Uint8Array(1);
      if ((await file.read(extra, 0, 1, offset)).bytesRead !== 0) return null;
      const after = await file.stat({ bigint: true });
      if (
        before.dev !== after.dev ||
        before.ino !== after.ino ||
        before.size !== after.size ||
        before.mtimeNs !== after.mtimeNs ||
        before.ctimeNs !== after.ctimeNs
      )
        return null;
      return bytes;
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

/** The commit and date of the selected release, read without checking its files. */
export async function readInstalledVersion(
  root: string,
): Promise<ReleasePoint | null> {
  try {
    const current = await privateRoot(join(root, "current"));
    const versions = await privateRoot(join(root, "versions"));
    if (!current || !versions || dirname(current) !== versions) return null;
    const index = await readReleaseFile(
      current,
      ".quatilo/release.json",
      1024 * 1024,
    );
    if (!index) return null;
    const parsed = readRelease(
      JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(index)),
    );
    return parsed.kind === "release"
      ? {
          version: parsed.value.version ?? null,
          commit: parsed.value.commit,
          timestamp: parsed.value.timestamp,
        }
      : null;
  } catch {
    return null;
  }
}

export function createVersionIdentity(
  input: Readonly<{
    versions: string;
    platform: Platform;
  }>,
): (path: string) => Promise<InstalledVersion | null> {
  return async (path) => {
    try {
      const root = await privateRoot(path);
      const versions = await privateRoot(input.versions);
      if (!root || !versions || dirname(root) !== versions) return null;
      const index = await readReleaseFile(
        root,
        ".quatilo/release.json",
        1024 * 1024,
      );
      const evidence = await readReleaseFile(
        root,
        ".quatilo/release.evidence",
        8 * 1024 * 1024,
      );
      if (!index || !evidence) return null;
      const parsed = readRelease(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(index)),
      );
      if (parsed.kind !== "release") return null;
      const manifest = parsed.value.bundles[input.platform]?.manifest;
      if (!manifest) return null;
      for (const [name, digest] of Object.entries(manifest.files)) {
        const artifact = await readReleaseFile(root, name, maximumFileBytes);
        if (
          !artifact ||
          `sha256:${new Bun.CryptoHasher("sha256").update(artifact).digest("hex")}` !==
            digest
        )
          return null;
      }
      return {
        path: root,
        schema: manifest.schema,
        commit: parsed.value.commit,
        version: parsed.value.version ?? null,
        timestamp: parsed.value.timestamp,
      };
    } catch {
      return null;
    }
  };
}

import { expect, test } from "bun:test";
import {
  fingerprint,
  type Platform,
  releasePrograms,
  schemaFiles,
} from "@quatilo/release-schema";
import { releaseIndex } from "./release-index";

async function bundle(platform: Platform) {
  const files = Object.fromEntries(
    [...releasePrograms, ...schemaFiles].map((name) => [name, name]),
  );
  const archive = await new Bun.Archive(files, { compress: "gzip" }).bytes();
  return {
    archive,
    manifest: {
      platform,
      commit: "a".repeat(40),
      timestamp: "2026-12-11T12:00:00Z",
      schema: fingerprint(schemaFiles.map((file) => ({ file, text: file }))),
      files: Object.fromEntries(
        Object.entries(files).map(([name, text]) => [
          name,
          `sha256:${new Bun.CryptoHasher("sha256").update(text).digest("hex")}`,
        ]),
      ),
    },
  };
}

test("builds a complete index binding all three verified platform archives", async () => {
  const mac = await bundle("darwin-arm64");
  const linux = await bundle("linux-x64");
  const arm = await bundle("linux-arm64");
  const result = await releaseIndex(mac, linux, arm);
  expect(result.commit).toBe(mac.manifest.commit);
  expect(result.bundles["darwin-arm64"].manifest).toEqual(mac.manifest);
  expect(result.bundles["linux-x64"].manifest).toEqual(linux.manifest);
  expect(result.bundles["linux-arm64"]?.manifest).toEqual(arm.manifest);
  expect(result.bundles["linux-x64"].digest).toBe(
    `sha256:${new Bun.CryptoHasher("sha256").update(linux.archive).digest("hex")}`,
  );
});

test("rejects mutated archives, inconsistent metadata and the wrong target", async () => {
  const mac = await bundle("darwin-arm64");
  const linux = await bundle("linux-x64");
  const arm = await bundle("linux-arm64");
  const changed = linux.archive.slice();
  changed[0] ^= 1;
  await expect(
    releaseIndex(mac, linux, { ...arm, archive: changed }),
  ).rejects.toThrow();
  await expect(
    releaseIndex(
      mac,
      {
        ...linux,
        manifest: { ...linux.manifest, commit: "c".repeat(40) },
      },
      arm,
    ),
  ).rejects.toThrow();
  await expect(releaseIndex(mac, linux, linux)).rejects.toThrow();
  const forged = `sha256:${"f".repeat(64)}`;
  await expect(
    releaseIndex(
      { ...mac, manifest: { ...mac.manifest, schema: forged } },
      { ...linux, manifest: { ...linux.manifest, schema: forged } },
      arm,
    ),
  ).rejects.toThrow();
});

test("a stable index carries the version every manifest shares", async () => {
  const mac = await bundle("darwin-arm64");
  const linux = await bundle("linux-x64");
  const arm = await bundle("linux-arm64");
  const stable = (item: typeof mac) => ({
    ...item,
    manifest: { version: "v0.1.0", ...item.manifest },
  });
  const result = await releaseIndex(stable(mac), stable(linux), stable(arm));
  expect(result.version).toBe("v0.1.0");
  expect((await releaseIndex(mac, linux, arm)).version).toBeUndefined();
  await expect(releaseIndex(stable(mac), linux, arm)).rejects.toThrow();
  await expect(releaseIndex(stable(mac), stable(linux), arm)).rejects.toThrow();
});

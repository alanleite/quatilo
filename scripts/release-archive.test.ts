import { expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  truncate,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { releasePrograms, schemaFiles } from "@quatilo/release-schema";
import { releaseArchive } from "./release-archive";
import { releaseNoticeFiles } from "./release-notices";

test("archive contains the manifest's exact verified files and never overwrites", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-archive-"));
  try {
    const bundle = join(root, "bundle");
    const files: Record<string, string> = {};
    for (const name of [
      ...releasePrograms,
      ...schemaFiles,
      ...releaseNoticeFiles,
    ]) {
      const path = join(bundle, name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, name);
      files[name] =
        `sha256:${new Bun.CryptoHasher("sha256").update(name).digest("hex")}`;
    }
    const manifest = {
      commit: "a".repeat(40),
      timestamp: "2026-12-11T12:00:00Z",
      platform: "linux-x64",
      schema: `sha256:${"b".repeat(64)}`,
      files,
    };
    const output = join(root, "release.tar.gz");
    await releaseArchive(bundle, manifest, output);
    const entries = await new Bun.Archive(
      await Bun.file(output).arrayBuffer(),
    ).files();
    expect([...entries.keys()].toSorted()).toEqual(
      Object.keys(files).toSorted(),
    );
    expect(await entries.get("runner")?.text()).toBe("runner");
    for (const name of releaseNoticeFiles)
      expect(await entries.get(name)?.text()).toBe(name);
    const before = await readFile(output);
    await expect(releaseArchive(bundle, manifest, output)).rejects.toThrow();
    expect(await readFile(output)).toEqual(before);
    await writeFile(join(bundle, "THIRD_PARTY_NOTICES"), "tampered");
    const rejected = join(root, "tampered.tar.gz");
    await expect(releaseArchive(bundle, manifest, rejected)).rejects.toThrow();
    expect(await Bun.file(rejected).exists()).toBe(false);
    await writeFile(join(bundle, "THIRD_PARTY_NOTICES"), "THIRD_PARTY_NOTICES");
    await rm(join(bundle, "runner"));
    await symlink(join(bundle, "studio"), join(bundle, "runner"));
    await expect(releaseArchive(bundle, manifest, rejected)).rejects.toThrow(
      "invalid bundle path",
    );
    expect(await Bun.file(rejected).exists()).toBe(false);
    await rm(join(bundle, "runner"));
    await writeFile(join(bundle, "runner"), "");
    await truncate(join(bundle, "runner"), 513 * 1024 * 1024);
    await expect(releaseArchive(bundle, manifest, rejected)).rejects.toThrow(
      "size limit",
    );
    expect(await Bun.file(rejected).exists()).toBe(false);
    await truncate(join(bundle, "runner"), 0);
    for (const name of ["quatilo", "studio", "orchestrator"])
      await truncate(join(bundle, name), 400 * 1024 * 1024);
    await expect(releaseArchive(bundle, manifest, rejected)).rejects.toThrow(
      "size limit",
    );
    expect(await Bun.file(rejected).exists()).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

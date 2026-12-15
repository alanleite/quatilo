import { afterAll, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  readlink,
  realpath,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInstallation } from "../../src/adapters/installation";
import { installationContract } from "../../src/testing/installation.contract";

const folders: string[] = [];
afterAll(async () => {
  for (const folder of folders)
    await rm(folder, { recursive: true, force: true });
});

async function setup(valid = true) {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-installation-"));
  folders.push(folder);
  const root = join(folder, "installation");
  const versions = join(folder, "versions");
  const previous = join(versions, "previous");
  const candidate = join(versions, "candidate");
  for (const path of [root, versions, previous, candidate])
    await mkdir(path, { mode: 0o700 });
  const canonicalPrevious = await realpath(previous);
  const canonicalCandidate = await realpath(candidate);
  await symlink(canonicalPrevious, join(root, "current"));
  const installation = createInstallation({
    root,
    versions,
    identify: async (path) =>
      valid
        ? {
            path,
            schema: `sha256:${"a".repeat(64)}`,
            commit: null,
            version: null,
            timestamp: "2026-12-11T12:00:00Z",
          }
        : null,
    validate: async () => [],
    stopRunner: async () => "stopped",
    stopServices: async () => true,
    migrate: async () => "ready",
    databaseMatches: async () => true,
    start: async () => true,
    healthy: async () => true,
  });
  return {
    installation,
    root,
    versions,
    previous: canonicalPrevious,
    candidate: canonicalCandidate,
    selected: () => realpath(join(root, "current")),
  };
}

installationContract("disk and service stand-in", setup);

test("switch refuses an unrelated target and never overwrites a regular current file", async () => {
  const h = await setup();
  expect(
    await h.installation.stopRunner({
      force: false,
      rollback: false,
      fenceToken: "a".repeat(64),
    }),
  ).toBe("stopped");
  expect(await h.installation.stopServices()).toBe(true);
  expect(await h.installation.select("/")).toBe(false);
  const current = join(h.root, "current");
  expect(await readlink(current)).toBe(h.previous);
  await rm(current);
  await writeFile(current, "keep");
  expect(await h.installation.select(h.candidate)).toBe(false);
  expect(await Bun.file(current).text()).toBe("keep");
});

test("upgrade refuses a missing, unmanaged or unidentified current version", async () => {
  const h = await setup();
  const current = join(h.root, "current");
  await rm(current);
  expect(await h.installation.current()).toBeNull();
  expect(await Bun.file(current).exists()).toBe(false);
  await symlink(h.root, current);
  expect(await h.installation.current()).toBeNull();
  const invalid = await setup(false);
  expect(await invalid.installation.current()).toBeNull();
});

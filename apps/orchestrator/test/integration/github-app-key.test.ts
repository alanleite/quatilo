import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { appKeyIsPrivate } from "../../src/adapters/github-app-key.ts";

test("an App key must be a readable local file outside the workspace and repository, even through a symlink", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-app-key-"));
  try {
    const workspace = join(root, "workspace");
    const repository = join(root, "repository");
    await mkdir(workspace);
    await mkdir(repository);
    const outside = join(root, "app.pem");
    const inside = join(workspace, "app.pem");
    const link = join(root, "link.pem");
    await writeFile(outside, "key");
    await writeFile(inside, "key");
    await symlink(inside, link);
    expect(await appKeyIsPrivate(outside, workspace, repository)).toBe(true);
    expect(await appKeyIsPrivate(inside, workspace, repository)).toBe(false);
    expect(await appKeyIsPrivate(link, workspace, repository)).toBe(false);
    expect(
      await appKeyIsPrivate(
        join(repository, "missing.pem"),
        workspace,
        repository,
      ),
    ).toBe(false);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

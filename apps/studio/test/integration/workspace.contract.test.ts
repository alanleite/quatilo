// The folder workspace on the real disk passes the same contract as the fake.
import { afterAll, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { dump } from "js-yaml";
import { createFolderWorkspace } from "../../src/adapters/folder-workspace.ts";
import { workspaceContract } from "../../src/testing/workspace.contract.ts";

const folders: string[] = [];
afterAll(() => {
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});

test("a text file reached through a link outside the workspace is unreadable", async () => {
  const folder = mkdtempSync(join(tmpdir(), "studio-workspace-"));
  const outside = mkdtempSync(join(tmpdir(), "studio-outside-"));
  folders.push(folder, outside);
  writeFileSync(join(outside, "secret.md"), "not for rounds");
  symlinkSync(join(outside, "secret.md"), join(folder, "round.md"));
  expect(await createFolderWorkspace(folder).text("round.md")).toEqual({
    unreadable: "it is outside the workspace",
  });
});

workspaceContract("folder", async () => {
  const folder = mkdtempSync(join(tmpdir(), "studio-workspace-"));
  folders.push(folder);
  const writeText = async (path: string, text: string) => {
    mkdirSync(dirname(join(folder, path)), { recursive: true });
    writeFileSync(join(folder, path), text);
  };
  return {
    workspace: createFolderWorkspace(folder),
    write: (path, content) =>
      writeText(
        path,
        path.endsWith(".json") ? JSON.stringify(content) : dump(content),
      ),
    writeText,
  };
});

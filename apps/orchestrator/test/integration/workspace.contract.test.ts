// The workspace folder passes the same contract as the fake.
import { afterAll, expect, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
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

test("an unreadable folder is an unreadable file; a missing one declares nothing", async () => {
  const root = mkdtempSync(join(tmpdir(), "orchestrator-ws-"));
  folders.push(root);
  mkdirSync(join(root, "services"));
  chmodSync(join(root, "services"), 0o000);
  try {
    const ws = createFolderWorkspace(root);
    const services = await ws.services();
    expect(services).toHaveLength(1);
    expect(services[0]?.file).toBe("services");
    expect("unreadable" in (services[0]?.content ?? {})).toBe(true);
    expect(await ws.listeners()).toEqual([]);
  } finally {
    chmodSync(join(root, "services"), 0o755);
  }
});

workspaceContract("folder", async (seed) => {
  const root = mkdtempSync(join(tmpdir(), "orchestrator-ws-"));
  folders.push(root);
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  };
  for (const [folder, files] of [
    ["listeners", seed.listeners],
    ["executions", seed.executions],
    ["services", seed.services],
  ] as const)
    for (const [file, value] of Object.entries(files))
      write(`${folder}/${file}`, dump(value));
  for (const skill of seed.skills)
    write(`.opencode/skills/${skill}/SKILL.md`, `---\nname: ${skill}\n---\n`);
  write(".opencode/skills/not-a-skill/notes.md", "no SKILL.md here");
  if (seed.options !== null) write("orchestrator.yaml", dump(seed.options));
  if (typeof seed.env === "string") write(".env", seed.env);
  else if (seed.env !== null) mkdirSync(join(root, ".env"));
  if (seed.models !== null) write("models.yaml", dump(seed.models));
  if (seed.opencode !== null)
    write("opencode.json", JSON.stringify(seed.opencode));
  return createFolderWorkspace(root);
});

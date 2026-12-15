import { afterAll, beforeAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

let root: string;
let skill: string;
const checker = join(import.meta.dir, "check-pstack.ts");
const header = "---\nname: test-skill\ndescription: Test fixture.\n---\n";
beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), "check-pstack-test-"));
  skill = join(root, "package", "test-skill");
  mkdirSync(skill, { recursive: true });
});
afterAll(() => rmSync(root, { recursive: true, force: true }));
function run(content: string) {
  writeFileSync(join(skill, "SKILL.md"), content);
  const result = Bun.spawnSync([
    "bun",
    checker,
    join(root, "package"),
    join(root, "global"),
    join(root, "project"),
  ]);
  return {
    code: result.exitCode,
    output: result.stdout.toString() + result.stderr.toString(),
  };
}
for (const [text, detected] of [
  ["Use Cursor.", true],
  ["Use claude-opus-5-5-high-fast.", true],
  ["Set subagent_type: poteto-agent.", true],
  ["Call the Task tool.", true],
  ["Invoke Task(prompt).", true],
  ["Use Cursor. <!-- pstack-check: allow-cursor -->", false],
  ["Move the cursor to the next character.", false],
  [
    "Adapted from pstack by Lauren Tan (@poteto), `cursor/plugins`, revision",
    false,
  ],
  [
    "precedence over the upstream Cursor-specific workflow below. Use Cursor.",
    true,
  ],
] as const) {
  test(`Cursor detection: ${text}`, () => {
    const result = run(`${header}\n${text}\n`);
    expect(result.output.includes("Cursor-specific reference")).toBe(detected);
    expect(result.code).toBe(detected ? 1 : 0);
  });
}
test("rejects duplicate keys and aliases", () => {
  for (const yaml of [
    "name: test-skill\nname: test-skill\ndescription: Test",
    "name: &name test-skill\ndescription: *name",
  ]) {
    expect(run(`---\n${yaml}\n---\n`).output).toContain(
      "invalid YAML frontmatter",
    );
  }
});
test("detects broken links and ignores fenced links", () => {
  expect(run(`${header}\n[missing](missing.md)\n`).output).toContain(
    "broken link missing.md",
  );
  expect(run(`${header}\n\`\`\`\n[missing](missing.md)\n\`\`\`\n`).code).toBe(
    0,
  );
});
test("accepts links to directories", () => {
  mkdirSync(join(skill, "references"), { recursive: true });
  expect(run(`${header}\n[refs](references/)\n`).code).toBe(0);
});
test("repository copies shadow global skills with the same ID", () => {
  const global = join(root, "global", "test-skill");
  mkdirSync(global, { recursive: true });
  writeFileSync(join(global, "SKILL.md"), header);
  const result = run(`${header}\nBody.\n`);
  expect(result.code).toBe(0);
  expect(result.output).toContain("repository copy is official");
  rmSync(join(root, "global"), { recursive: true, force: true });
});
test("rejects duplicate IDs inside the repository", () => {
  const copy = join(root, "project", "nested", "test-skill");
  mkdirSync(copy, { recursive: true });
  writeFileSync(join(copy, "SKILL.md"), header);
  const result = run(`${header}\nBody.\n`);
  expect(result.code).toBe(1);
  expect(result.output).toContain('duplicate skill ID "test-skill"');
  rmSync(join(root, "project"), { recursive: true, force: true });
});

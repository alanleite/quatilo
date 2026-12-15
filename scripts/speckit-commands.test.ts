// The Spec Kit commands are prompts, so these tests pin the project rules they
// must keep stating; a behavior change goes through the prompt text.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const command = (name: string) =>
  readFileSync(
    join(import.meta.dir, "..", ".opencode", "commands", `speckit.${name}.md`),
    "utf8",
  );

test("specify numbers the spec folder after an NNN- branch before scanning specs/", () => {
  const text = command("specify");
  const branchRule = text.indexOf(
    "if the current Git branch (`git branch --show-current`) starts with a three-digit number and a hyphen (`NNN-`), the prefix is that number",
  );
  const scan = text.indexOf("next available 3-digit number");
  expect(branchRule).toBeGreaterThan(-1);
  expect(scan).toBeGreaterThan(branchRule);
});

test("tasks offers no handoff that skips analyze", () => {
  const frontmatter = command("tasks").split("\n---\n")[0];
  expect(frontmatter).toContain("agent: speckit.analyze");
  expect(frontmatter).not.toContain("agent: speckit.implement");
});

test("implement reads spec.md and never asks yes/no without a person", () => {
  const text = command("implement");
  expect(text).toContain("**REQUIRED**: Read spec.md");
  expect(text).toContain(
    "When no person answers this session (another agent started it and receives the final answer), do not ask: stop before step 3",
  );
});

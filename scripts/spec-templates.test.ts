// The Spec Kit templates become files under specs/, which markdown:check lints
// with the root configuration plus specs/.markdownlint-cli2.jsonc. A template
// must pass that lint as written, and must hold no paragraph that is only
// emphasis: a filled copy that drops its final punctuation fails MD036.
import { afterAll, expect, test } from "bun:test";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const root = join(import.meta.dir, "..");
const templates = ["spec", "plan", "tasks", "checklist"].map(
  (name) => `${name}-template.md`,
);
const work = mkdtempSync(join(tmpdir(), "spec-templates-"));
afterAll(() => rmSync(work, { recursive: true, force: true }));

test("the spec templates pass the specs/ Markdown lint", () => {
  mkdirSync(join(work, "specs", "000-templates"), { recursive: true });
  copyFileSync(
    join(root, ".markdownlint-cli2.jsonc"),
    join(work, ".markdownlint-cli2.jsonc"),
  );
  copyFileSync(
    join(root, "specs", ".markdownlint-cli2.jsonc"),
    join(work, "specs", ".markdownlint-cli2.jsonc"),
  );
  for (const template of templates)
    copyFileSync(
      join(root, ".specify", "templates", template),
      join(work, "specs", "000-templates", template),
    );
  const result = Bun.spawnSync(
    [
      process.execPath,
      join(
        root,
        "node_modules",
        "markdownlint-cli2",
        "markdownlint-cli2-bin.mjs",
      ),
      "specs/000-templates/*.md",
    ],
    { cwd: work, stdout: "pipe", stderr: "pipe" },
  );
  const output = `${result.stdout}${result.stderr}`;
  expect(output).toContain(`Linting: ${templates.length} file`);
  expect(output).toContain("Summary: 0 issues");
  expect(result.exitCode).toBe(0);
});

test("no spec template line is only emphasis", () => {
  const emphasisOnly = /^(\*\*[^*]+\*\*|\*[^*]+\*|__[^_]+__|_[^_]+_)$/;
  const found: string[] = [];
  for (const template of templates) {
    let fenced = false;
    const lines = readFileSync(
      join(root, ".specify", "templates", template),
      "utf8",
    ).split("\n");
    lines.forEach((line, index) => {
      if (/^\s*```/.test(line)) fenced = !fenced;
      const text = line.replace(/^\s*(>\s*)*/, "").trim();
      if (!fenced && emphasisOnly.test(text))
        found.push(`${template}:${index + 1}: ${text}`);
    });
  }
  expect(found).toEqual([]);
});

// The docs this feature changes name it (FR-023, FR-024, SC-009).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "../../..");

function item(page: string, title: RegExp): string {
  const text = readFileSync(join(root, page), "utf8");
  const start = text.search(title);
  expect(start).toBeGreaterThanOrEqual(0);
  return text.slice(start).split(/\n\n/)[0] ?? "";
}

test("the Repository decision names the fact log package", () => {
  const repository = item(
    "docs/architecture/decisions.md",
    /^\*\*Repository: monorepo\*\*/m,
  );
  expect(repository).toContain("`packages/fact-log`");
  expect(repository).toContain("`packages/github-auth`");
});

test("How we work names the prepare command and the integration database", () => {
  const paragraph = item(
    "docs/contributing/how-we-work.md",
    /^\*\*Development database\*\*/m,
  );
  expect(paragraph).toContain("`bun run db:prepare`");
  expect(paragraph).toContain("`bun run test:integration` creates");
  expect(paragraph).toContain(
    "Tests never use an externally supplied database",
  );
  expect(paragraph).toContain("`bun run check` does not run integration");
});

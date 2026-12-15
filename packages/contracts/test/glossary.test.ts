import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const docs = join(import.meta.dir, "../../../docs");

/** The definition that follows a bold term written as `**Term**\` on its own line. */
function definitionOf(page: string, term: string): string | undefined {
  const lines = page.split("\n");
  const index = lines.indexOf(`**${term}**\\`);
  if (index === -1) return undefined;
  return lines[index + 1]?.trim();
}

// SC-007 of spec 001 put these terms in the product glossary; they are
// implementation terms, so they now live on the Communication page.
test("the Communication page defines the terms the contracts use (SC-007)", () => {
  const communication = readFileSync(
    join(docs, "architecture/communication.md"),
    "utf8",
  );
  for (const term of ["Event", "Fact", "Work item", "Envelope", "Actor"]) {
    const definition = definitionOf(communication, term);
    expect(
      definition,
      `docs/architecture/communication.md defines ${term}`,
    ).toBeString();
    expect(definition?.length ?? 0).toBeGreaterThan(0);
  }
});

test("How we work lists the contracts drift check in what bun run check runs (FR-020)", () => {
  const howWeWork = readFileSync(
    join(docs, "contributing/how-we-work.md"),
    "utf8",
  );
  const oneCommand = definitionOf(howWeWork, "One command");
  expect(oneCommand).toContain("bun run check");
  expect(oneCommand).toContain("drift check");
  expect(oneCommand).toContain("event contracts");
});

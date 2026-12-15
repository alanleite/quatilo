// The app is a whole app a company can copy: it reaches Studio only through
// its API, so it declares no database library and no Quatilo package (SC-006).
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

const manifest = JSON.parse(
  readFileSync(resolve(import.meta.dir, "../package.json"), "utf8"),
) as { dependencies?: Record<string, string> };

const forbidden = (name: string) =>
  name.startsWith("@quatilo/") ||
  ["postgres", "pg", "bun:sqlite", "@electric-sql/pglite"].includes(name);

test("the web app declares no database library and no Quatilo package", () => {
  const names = Object.keys(manifest.dependencies ?? {});
  expect(names.filter(forbidden)).toEqual([]);
  expect(names.toSorted()).toEqual(["parse5", "react", "react-dom"]);
});

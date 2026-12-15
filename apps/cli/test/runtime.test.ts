import { expect, test } from "bun:test";
import { program } from "../src/app/runtime";

test("source and compiled installations select their own programs", () => {
  expect(program("/repo", "studio", false)).toEqual([
    "bun",
    "/repo/apps/studio/src/main.ts",
  ]);
  expect(program("/release", "studio", true)).toEqual(["/release/studio"]);
  expect(program("/repo", "db-prepare", false)).toEqual([
    "bun",
    "/repo/scripts/db-prepare.ts",
  ]);
  expect(program("/release", "db-prepare", true)).toEqual([
    "/release/db-prepare",
  ]);
});

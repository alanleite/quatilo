import { expect, test } from "bun:test";
import { contextOf } from "../../src/app/context.ts";
import { studio } from "./harness.ts";

test("a generated batch can reserve its additional decision IDs", async () => {
  const context = await contextOf(studio().ports, 40);
  expect(context.ids).toHaveLength(64);
  expect(new Set(context.ids).size).toBe(64);
});

import { expect, test } from "bun:test";
import { syntheticExit } from "./outcome.ts";

test("an unexpected provider interaction fails even when fallback succeeds", () => {
  expect(syntheticExit(0, "")).toBe(0);
  expect(syntheticExit(0, "unexpected request\n")).toBe(1);
  expect(syntheticExit(7, "unexpected request\n")).toBe(7);
});

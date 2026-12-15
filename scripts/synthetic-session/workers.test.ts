import { expect, test } from "bun:test";
import { integrationWorkers } from "./workers.ts";

test("integration runs one worker per CPU, at least one and at most four", () => {
  expect(integrationWorkers(0)).toBe(1);
  expect(integrationWorkers(1)).toBe(1);
  expect(integrationWorkers(2)).toBe(2);
  expect(integrationWorkers(4)).toBe(4);
  expect(integrationWorkers(24)).toBe(4);
});

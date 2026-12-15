import { expect, test } from "bun:test";
import { flagsConformance } from "@quatilo/contracts/testing";
import { transition } from "../src/domain/flags";
import { createFakeFlags } from "../src/testing";

flagsConformance(async (now, inventory) => createFakeFlags(now, inventory));

test("replaying an operation never performs its effect twice", () => {
  const request = {
    capability: "flags",
    version: 1,
    operation: "set",
    data: {
      flag: "x",
      environment: "stage",
      operationId: "one",
      percentage: 10,
    },
  };
  const first = transition([], request, "2026-12-12T00:00:00Z");
  const again = transition(first.state, request, "2026-12-12T00:00:01Z");
  expect(again.state).toEqual(first.state);
  expect(again.state).toHaveLength(1);
});

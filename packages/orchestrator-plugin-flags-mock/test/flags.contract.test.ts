import { expect, test } from "bun:test";
import { flagsConformance } from "@quatilo/contracts/testing";
import { serviceRequest } from "../src/domain/service";

flagsConformance(async (now, inventory) => {
  let state: Parameters<typeof serviceRequest>[0] = [];
  return async (request) => {
    const result = serviceRequest(state, request, now(), inventory);
    state = result.changes;
    return result.response;
  };
});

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
  const first = serviceRequest([], request, "2026-12-12T00:00:00Z");
  const again = serviceRequest(first.changes, request, "2026-12-12T00:00:01Z");
  expect(again.changes).toEqual(first.changes);
  expect(again.changes).toHaveLength(1);
});

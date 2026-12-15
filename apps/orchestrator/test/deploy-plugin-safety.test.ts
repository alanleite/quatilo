import { expect, test } from "bun:test";
import { interpretPlugin } from "../src/domain/capability-plugins.ts";

test("a deploy with an unknown outcome never succeeds", () => {
  const target = {
    service: "shop",
    environment: "stage",
    version: "v1",
    operationId: "one",
  };
  const invocation = {
    capability: "deploy" as const,
    operation: "deploy",
    data: target,
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  };
  expect(
    interpretPlugin(
      invocation,
      {
        capability: "deploy",
        version: 1,
        operation: "deploy",
        data: { ...target, state: "unknown", observedAt: invocation.now },
      },
      true,
    ),
  ).toMatchObject({ kind: "hold", effectMayHaveHappened: true });
});

test("missing, invalid, failed, pending, stale and future deploy observations hold", () => {
  const target = {
    service: "shop",
    environment: "stage",
    version: "v1",
    operationId: "one",
  };
  const invocation = {
    capability: "deploy" as const,
    operation: "deploy",
    data: target,
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  };
  const response = (state: string, observedAt: string) => ({
    capability: "deploy",
    version: 1,
    operation: "deploy",
    data: { ...target, state, observedAt },
  });
  for (const result of [
    undefined,
    {},
    response("failed", invocation.now),
    response("pending", invocation.now),
    response("applied", "2026-12-11T23:59:00Z"),
    response("applied", "2026-12-12T00:01:00Z"),
  ])
    expect(interpretPlugin(invocation, result, true)).toMatchObject({
      kind: "hold",
      effectMayHaveHappened: true,
    });
});

import { expect, test } from "bun:test";
import { resolveRun } from "../../src/domain/resolution.ts";
import { started } from "../../src/testing/fixtures.ts";

test("a resolution requires the person, current role, identity and stopped run", () => {
  const run = {
    ...started().run,
    state: "stopped" as const,
    ended: {
      kind: "merge-unknown" as const,
      reason: "Outcome unknown",
      need: null,
    },
  };
  const request = {
    id: "request",
    artifact: run.artifact,
    actorKind: "person",
    execution: run.execution.id,
    roles: ["engineering"],
  };
  const at = { id: "fact", time: "2026-12-14T00:00:00Z" };
  expect(resolveRun(run, request, ["engineering"], at).run.state).toBe(
    "cancelled",
  );
  for (const [candidate, current, roles] of [
    [run, { ...request, actorKind: "component" }, ["engineering"]],
    [run, request, ["product"]],
    [{ ...run, state: "going" as const }, request, ["engineering"]],
    [{ ...run, state: "cancelled" as const }, request, ["engineering"]],
    [
      { ...run, ended: { ...run.ended, kind: "external-merge" as const } },
      request,
      ["engineering"],
    ],
    [
      { ...run, ended: { ...run.ended, kind: "resource-check" as const } },
      request,
      ["engineering"],
    ],
    [run, { ...request, artifact: "other" }, ["engineering"]],
    [run, { ...request, execution: "other" }, ["engineering"]],
  ] as const) {
    const result = resolveRun(candidate, current, roles, at);
    expect(result.run).toBe(candidate);
    expect(result.facts[0]?.type).toBe("execution-run.resolution-rejected");
  }
});

test.each(["resource-check", "external-merge"] as const)(
  "resolving %s requires the current hold and a current restart role",
  (kind) => {
    const run = {
      ...started().run,
      state: "stopped" as const,
      ended: { kind, reason: "Rollout held", need: null },
    };
    const request = {
      id: "request",
      artifact: run.artifact,
      actorKind: "person",
      execution: run.execution.id,
      roles: ["engineering"],
      causedBy: "hold",
      currentRolloutHold: "hold",
    };
    const at = { id: "reply", time: "2026-12-15T00:00:00Z" };
    const accepted = resolveRun(run, request, ["engineering"], at);
    expect(accepted.run.state).toBe("cancelled");
    expect(accepted.work).toEqual([]);
    expect(accepted.facts.map(({ type }) => type)).toEqual([
      "execution-run.resolved",
    ]);
    for (const result of [
      resolveRun(run, request, ["product"], at),
      resolveRun(run, { ...request, causedBy: "stale" }, ["engineering"], at),
    ]) {
      expect(result.run).toBe(run);
      expect(result.facts[0]?.type).toBe("execution-run.resolution-rejected");
    }
  },
);

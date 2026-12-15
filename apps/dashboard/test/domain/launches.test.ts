import { expect, test } from "bun:test";
import {
  allExecutions,
  executionCounts,
  executionMatches,
  executionView,
  httpsUrl,
  launchesView,
  orderedLaunches,
} from "../../src/domain/launches.ts";
import { createFakeDevDatabase } from "../../src/testing/dev-database.fake.ts";
import { launchIds, launchSeed } from "../../src/testing/seed.ts";

const reads = async () => {
  const db = createFakeDevDatabase(launchSeed);
  const executions = await db.executions();
  const launches = await db.launches();
  if (!executions.ok || !launches.ok) throw new Error("expected reads");
  return { executions: executions.data, launches: launches.data };
};

test("an execution stopped by a partial merge waits for a person; an accepted resolution reads as Resolved", async () => {
  const { executions } = await reads();
  const views = executions.rows.map((row) =>
    executionView(row, executions.facts),
  );
  const byId = new Map(views.map((view) => [view.row.id, view]));
  expect(byId.get(launchIds.stopped)).toMatchObject({
    kind: "needs-person",
    endedKind: "partial-merge",
    reason: "web #18 was refused",
    resolution: null,
  });
  expect(byId.get(launchIds.resolved)).toMatchObject({
    kind: "resolved",
    endedKind: "merge-unknown",
    resolution: { state: "resolved", person: "alan", note: "Merged by hand" },
  });
  expect(byId.get(launchIds.launched)?.kind).toBe("finished");
  expect(
    byId.get(launchIds.stopped)?.steps.map((s) => [s.id, s.outcome]),
  ).toEqual([
    ["code", "done"],
    ["merge", null],
  ]);
  expect(
    byId.get(launchIds.stopped)?.pulls.map((p) => [p.service, p.state]),
  ).toEqual([
    ["api", "merged"],
    ["web", "refused"],
  ]);
  expect(executionCounts(views).slice(0, 2)).toEqual([
    { kind: "needs-person", count: 1 },
    { kind: "rollout-hold", count: 0 },
  ]);
  expect(
    views.filter((v) => executionMatches(v, { kinds: ["resolved"], query: "" }))
      .length,
  ).toBe(1);
  expect(
    views.filter((v) =>
      executionMatches(v, { ...allExecutions, query: "gift" }),
    ).length,
  ).toBe(1);
});

test("a resolution request not yet answered is pending, a rejected one keeps its reason, and a rollout wait holds", async () => {
  const { executions } = await reads();
  const row = executions.rows.find((r) => r.id === launchIds.stopped);
  if (!row) throw new Error("seed changed");
  const request = {
    order: "100",
    id: "d0000000-0000-4000-8000-0000000000aa",
    type: "execution-run.resolution-requested",
    time: "2026-12-07T10:30:00.000Z",
    actorKind: "person",
    actorId: "ana",
    executionRun: row.id,
    payload: { note: "Checked" },
  };
  expect(
    executionView(row, [...executions.facts, request]).resolution?.state,
  ).toBe("pending");
  const rejected = {
    ...request,
    order: "101",
    id: "d0000000-0000-4000-8000-0000000000ab",
    type: "execution-run.resolution-rejected",
    actorKind: "component",
    actorId: "orchestrator",
    payload: { request: request.id, reason: "Not the restart role" },
  };
  expect(
    executionView(row, [...executions.facts, request, rejected]).resolution,
  ).toMatchObject({
    state: "rejected",
    reason: "Not the restart role",
  });
  const hold = executionView(
    {
      ...row,
      document: {
        ...(row.document as object),
        ended: { kind: "resource-check", reason: "flag missing" },
      },
    },
    [],
  );
  expect(hold).toMatchObject({
    kind: "rollout-hold",
    endedKind: "resource-check",
  });
});

test("a launch shows its comparison, checks with breaches, effects, decisions, approved rollout and place in its area", async () => {
  const { launches } = await reads();
  const views = orderedLaunches(launchesView(launches));
  expect(views.map((v) => v.row.id)).toEqual([
    launchIds.launched,
    launchIds.queued,
  ]);
  const [launched, queued] = views;
  expect(launched).toMatchObject({
    stage: "awaiting-comparison",
    area: "checkout",
    pending: { kind: "comparison", actions: ["promote", "disable", "recheck"] },
    comparison: { status: "ready", difference: 0.03 },
    rolloutHash: expect.stringMatching(/^sha256:/),
    queue: null,
  });
  expect(
    launched?.checks[0]?.readings.map((r) => [r.metric, r.breached, r.problem]),
  ).toEqual([
    ["checkout-errors", false, null],
    ["api-errors", false, "not-configured"],
  ]);
  expect(launched?.effects.map((e) => [e.effect, e.outcome])).toEqual([
    ["configure", "confirmed"],
    ["target", "confirmed"],
  ]);
  expect(
    launched?.decisions.map((d) => [
      d.row.person,
      d.action,
      d.accepted,
      d.reason,
    ]),
  ).toEqual([
    [
      "bruno",
      "promote",
      false,
      "The recorded roles do not authorize this decision.",
    ],
  ]);
  expect(queued?.queue).toEqual({
    position: 1,
    waiting: 1,
    holder: launchIds.launched,
  });
});

test("a reading past its limit in the worse direction is a breach", async () => {
  const { launches } = await reads();
  const facts = launches.facts.map((fact) =>
    fact.type === "launch.protection-checked"
      ? {
          ...fact,
          payload: {
            readings: [
              {
                metric: "errors",
                worseWhen: "higher",
                limit: 0.01,
                value: 0.02,
              },
              {
                metric: "conversion",
                worseWhen: "lower",
                limit: 0.3,
                value: 0.2,
              },
              { metric: "fine", worseWhen: "lower", limit: 0.3, value: 0.4 },
            ],
          },
        }
      : fact,
  );
  const [view] = launchesView({ ...launches, facts }).filter(
    (v) => v.checks.length,
  );
  expect(view?.checks[0]?.readings.map((r) => r.breached)).toEqual([
    true,
    true,
    false,
  ]);
});

test("a rollout hold a person resolved reads as Resolved, its request after the hold that opened it", async () => {
  const { executions } = await reads();
  const row = executions.rows.find((r) => r.id === launchIds.stopped);
  if (!row) throw new Error("seed changed");
  const fact = (
    order: string,
    id: string,
    type: string,
    payload: unknown,
    person = false,
  ) => ({
    order,
    id,
    type,
    time: `2026-12-07T11:0${order.slice(-1)}:00.000Z`,
    actorKind: person ? "person" : "component",
    actorId: person ? "ana" : "orchestrator",
    executionRun: row.id,
    payload,
  });
  const hold = fact(
    "200",
    "d0000000-0000-4000-8000-0000000000c1",
    "execution-rollout.wait-changed",
    {
      executionRun: row.id,
      pending: { kind: "resource-check", reason: "the flag is missing" },
    },
  );
  const request = fact(
    "201",
    "d0000000-0000-4000-8000-0000000000c2",
    "execution-run.resolution-requested",
    { note: "Flag created by hand" },
    true,
  );
  const resolved = fact(
    "202",
    "d0000000-0000-4000-8000-0000000000c3",
    "execution-run.resolved",
    { request: request.id },
  );
  const cancelled = {
    ...row,
    state: "cancelled",
    document: {
      ...(row.document as object),
      ended: { kind: "resource-check", reason: "the flag is missing" },
    },
  };
  const facts = [...executions.facts, hold, request, resolved];
  expect(executionView(cancelled, facts)).toMatchObject({
    kind: "resolved",
    endedKind: "resource-check",
    resolution: {
      state: "resolved",
      person: "ana",
      note: "Flag created by hand",
    },
  });
  const held = {
    ...row,
    document: { ...(row.document as object), ended: null },
  };
  expect(
    executionView(held, [...executions.facts, hold, request]).resolution?.state,
  ).toBe("pending");
});

test("only an https pull request link is kept for the page", () => {
  expect(httpsUrl("https://github.com/o/r/pull/4")).toBe(
    "https://github.com/o/r/pull/4",
  );
  expect(httpsUrl("javascript:alert(1)")).toBeNull();
  expect(httpsUrl(" JavaScript:alert(1)")).toBeNull();
  expect(httpsUrl("http://example.com/1")).toBeNull();
  expect(httpsUrl("data:text/html,x")).toBeNull();
  expect(httpsUrl(null)).toBeNull();
});

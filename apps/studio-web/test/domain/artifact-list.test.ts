import { expect, test } from "bun:test";
import type { ArtifactSummary, Step } from "../../src/domain/api.ts";
import {
  activityReads,
  allActive,
  appendPage,
  filtersFromSearch,
  filtersSearch,
  listQuery,
  onListSignal,
  sinceOf,
  summaryName,
  summaryProgress,
  summaryRow,
  waitingForMe,
  waitingReads,
  withFlow,
} from "../../src/domain/artifact-list.ts";
import type { Navigation } from "../../src/domain/navigation.ts";
import { decisionStep } from "../../src/testing/cycle-fixtures.ts";

const summary = (
  id: string,
  run: ArtifactSummary["flowRun"] = null,
  more: Partial<ArtifactSummary> = {},
): ArtifactSummary => ({
  id,
  title: null,
  createdBy: "ana",
  createdAt: "2026-12-10T10:00:00.000Z",
  updatedAt: "2026-12-11T10:00:00.000Z",
  archived: false,
  archivedAt: null,
  archivedBy: null,
  flowRun: run,
  ...more,
});

const running = (
  state: "open" | "failed" | "writing" | "waiting",
): NonNullable<ArtifactSummary["flowRun"]> => ({
  id: "run-1",
  flow: { id: "bet", name: "Bet", version: 1 },
  state: "running",
  step: { id: "decision", name: "Decision", state, version: 2 },
});

const navigation: Navigation = {
  primaryAction: null,
  title: null,
  journey: ["idea", "bet"],
  stages: [],
  meters: [],
};

test("filters send only what differs from the default, a step only with its flow", () => {
  expect(listQuery(allActive, undefined, 50)).toEqual({ limit: 50 });
  expect(
    listQuery(
      {
        archive: "archived",
        flow: "bet",
        step: "decision",
        needsMe: true,
        stopped: false,
        changed: "7d",
      },
      "2026-12-07T00:00:00.000Z",
      100,
    ),
  ).toEqual({
    archive: "archived",
    flow: "bet",
    step: "decision",
    needsMe: true,
    updatedSince: "2026-12-07T00:00:00.000Z",
    limit: 100,
  });
  expect(listQuery({ ...allActive, step: "decision" }, undefined, 50)).toEqual({
    limit: 50,
  });
  expect(listQuery({ ...allActive, stopped: true }, undefined, 50)).toEqual({
    executionStopped: true,
    limit: 50,
  });
});

test("a changed-since window starts that long before the person's clock", () => {
  const now = Date.UTC(2026, 11, 14, 12);
  expect(sinceOf("any", now)).toBeUndefined();
  expect(sinceOf("24h", now)).toBe("2026-12-13T12:00:00.000Z");
  expect(sinceOf("7d", now)).toBe("2026-12-07T12:00:00.000Z");
  expect(sinceOf("30d", now)).toBe("2026-11-14T12:00:00.000Z");
});

test("filters round-trip through the address; odd values read as their default", () => {
  const chosen = {
    archive: "all" as const,
    flow: "bet",
    step: "decision",
    needsMe: true,
    stopped: true,
    changed: "30d" as const,
  };
  expect(filtersSearch(chosen)).toBe(
    "?archive=all&flow=bet&step=decision&needsMe=true&stopped=true&changed=30d",
  );
  expect(filtersFromSearch(filtersSearch(chosen))).toEqual(chosen);
  expect(filtersSearch(allActive)).toBe("");
  expect(filtersFromSearch("")).toEqual(allActive);
  expect(filtersFromSearch("?step=decision&archive=x&changed=2y")).toEqual(
    allActive,
  );
});

test("choosing another flow clears the step; the same flow keeps it", () => {
  const at = { ...allActive, flow: "bet", step: "decision" };
  expect(withFlow(at, "idea")).toEqual({ ...allActive, flow: "idea" });
  expect(withFlow(at, null)).toEqual(allActive);
  expect(withFlow(at, "bet")).toEqual(at);
});

test("a next page adds only artifacts not shown yet", () => {
  const shown = [summary("a"), summary("b")];
  expect(
    appendPage(shown, {
      artifacts: [summary("b"), summary("c")],
      nextCursor: null,
    }).map((a) => a.id),
  ).toEqual(["a", "b", "c"]);
});

test("a signal reads one page again and only says a longer list changed", () => {
  expect(onListSignal(0)).toBe("read");
  expect(onListSignal(1)).toBe("read");
  expect(onListSignal(2)).toBe("notify");
});

test("a row names the summary, where its latest flow stands and what opens", () => {
  expect(summaryName(summary("12345678-x"), null)).toBe("12345678");
  expect(summaryName(summary("12345678-x", running("open")), null)).toBe(
    "Bet · 12345678",
  );
  expect(summaryName(summary("a", null, { title: "Pix" }), "Other")).toBe(
    "Pix",
  );
  expect(summaryName(summary("a"), "Known")).toBe("Known");
  const open = summaryRow(summary("a", running("open")), "A");
  expect([open.status, open.tone, open.open]).toEqual([
    "Bet: Decision · Open",
    "purple",
    { flowRun: "run-1", step: "decision" },
  ]);
  const done = summaryRow(
    summary("a", {
      id: "r",
      flow: { id: "bet", name: "Bet", version: 1 },
      state: "finished",
      step: { id: "decision", name: "Decision", state: "finished", version: 1 },
    }),
    "A",
  );
  expect([done.status, done.tone, done.open]).toEqual([
    "Bet: finished",
    "green",
    null,
  ]);
  expect(summaryRow(summary("a"), "A").status).toBe("No flow run");
  expect(summaryRow(summary("a"), "A").tags).toEqual([]);
  expect(
    summaryRow(summary("a", null, { tags: ["hotfix", "long-term-plan"] }), "A")
      .tags,
  ).toEqual(["hotfix", "long-term-plan"]);
  expect(
    summaryRow(
      summary("a", null, {
        archived: true,
        archivedBy: "bea",
        archivedAt: "2026-12-12T08:00:00.000Z",
      }),
      "A",
    ).archived,
  ).toEqual({ by: "bea", at: "2026-12-12T08:00:00.000Z" });
});

test("waiting work: an open step worded from its read, a failed round to ask again, an unread step counted", () => {
  const open = summary("open", running("open"));
  const failed = summary("failed", { ...running("failed"), id: "run-2" });
  const unread = summary("unread", { ...running("open"), id: "run-3" });
  const reads = waitingReads([open, failed, unread]);
  expect(reads.map((r) => r.artifact)).toEqual(["open", "unread"]);
  const step: Step = { ...decisionStep(null), flowRun: "run-1" };
  const { items, unread: count } = waitingForMe(
    navigation,
    "ana",
    [open, failed, unread],
    [
      { candidate: reads[0] as (typeof reads)[number], step },
      { candidate: reads[1] as (typeof reads)[number], step: null },
    ],
    (a) => a.id,
  );
  expect(count).toBe(1);
  expect(items.map((i) => [i.artifact, i.kind])).toEqual([
    ["open", "Approval"],
    ["failed", "Retry"],
  ]);
  expect(items[0]?.place).toEqual({ index: 2, total: 2 });
  expect(items[0]?.time).toBe("2026-12-11T10:00:00.000Z");
});

test("Home reads activity only where the latest flow run finished, and keeps an unread one apart", () => {
  const finished = summary("done", {
    id: "r",
    flow: { id: "change", name: "Change", version: 1 },
    state: "finished",
    step: { id: "plan", name: "Plan", state: "finished", version: 1 },
  });
  const writing = summary("writing", running("writing"));
  expect(activityReads([finished, writing])).toEqual(["done"]);
  const base = {
    artifact: "done",
    time: "2026-12-12T00:00:00Z",
    executionRun: "e",
  };
  const progress = summaryProgress(
    [finished, writing, summary("lost", null)],
    [
      {
        artifact: "done",
        events: [{ ...base, position: "1", type: "execution-run.started" }],
      },
      { artifact: "lost", events: null },
    ],
  );
  expect(progress.map((p) => [p.summary.id, p.moving, p.unread])).toEqual([
    ["done", true, false],
    ["writing", true, false],
    ["lost", false, true],
  ]);
  expect(progress[1]?.status).toBe("Bet · Decision");
  expect(progress[1]?.time).toBe("2026-12-11T10:00:00.000Z");
});

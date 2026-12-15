import { describe, expect, test } from "bun:test";
import {
  fallbackLabel,
  friendlyName,
  labelOf,
} from "../../src/domain/names.ts";
import type {
  AttemptRow,
  RunFactsRow,
  WorkItemRow,
} from "../../src/domain/rows.ts";
import {
  fallbackOf,
  holderOf,
  packLanes,
  ranModelOf,
  stateOf,
  timelineOf,
  unnamedGroup,
} from "../../src/domain/timeline.ts";

const now = "2026-12-07T22:30:00.000Z";
const at = (minute: number, second = 0) =>
  `2026-12-07T22:${String(minute).padStart(2, "0")}:${String(second).padStart(2, "0")}.000Z`;

const item = (id: string, over: Partial<WorkItemRow> = {}): WorkItemRow => ({
  seq: "1",
  id,
  type: "session.run",
  producer: "studio",
  actorId: "studio",
  artifact: null,
  flowRun: "staging-a",
  causedBy: null,
  payload: { session: { skill: "short-note", model: "glm-5.3-flash" } },
  enqueuedAt: at(0),
  state: "completed",
  attempt: 1,
  failedAttempts: 0,
  leaseEndsAt: null,
  flowOrdinal: 1,
  ...over,
});

const attempt = (
  itemId: string,
  n: number,
  from: string,
  to: string | null,
  ending: string | null,
  extra: Record<string, unknown> = {},
): AttemptRow => ({
  itemId,
  attempt: n,
  claimedAt: from,
  leaseEndsAt: at(59),
  endedAt: to,
  ending,
  diagnostic: null,
  extra,
});

const facts = (
  itemId: string,
  n: number,
  over: Partial<RunFactsRow> = {},
): RunFactsRow => ({
  itemId,
  attempt: n,
  place: null,
  actor: "component:runner",
  ended: null,
  evidence: null,
  problems: null,
  fallback: null,
  steps: [],
  ...over,
});

describe("friendly names", () => {
  test("label the skill, or the item type, and number within the flow run", () => {
    expect(labelOf("short-note", "session.run")).toBe("Short note");
    expect(labelOf("claim_check.v2", "x")).toBe("Claim check v2");
    expect(labelOf(null, "session.run")).toBe("Session run");
    expect(labelOf("  ", "")).toBe("Item");
    expect(friendlyName("html-page", "session.run", 4)).toEqual({
      label: "Html page",
      ordinal: 4,
      name: "Html page 4",
    });
  });

  test("a missing or broken ordinal reads 1, never 0 or NaN", () => {
    expect(friendlyName("x", "t", 0).name).toBe("X 1");
    expect(friendlyName("x", "t", Number.NaN).name).toBe("X 1");
    expect(friendlyName("x", "t", 2.5).name).toBe("X 1");
  });
});

describe("holderOf", () => {
  test("takes the attempt's claim column first, then the ending fact, then the actor", () => {
    expect(
      holderOf(
        { claimed_by: "runner-a" },
        { holder: { name: "runner-b" } },
        "component:runner/zeta",
      ),
    ).toBe("runner-a");
    expect(
      holderOf({}, { holder: { name: "runner-b", instance: "u1" } }, null),
    ).toBe("runner-b");
    expect(holderOf({}, null, "component:runner/zeta")).toBe("zeta");
  });

  test("reads name/instance text and prefers a key that says name", () => {
    expect(holderOf({ claimed_by: "runner-a/7f3a" }, null, null)).toBe(
      "runner-a",
    );
    expect(
      holderOf(
        { claimed_by_instance: "9b1c-x", claimed_by_name: "runner-b" },
        null,
        null,
      ),
    ).toBe("runner-b");
  });

  test("names nothing from today's data: the actor `runner`, other columns, bad names", () => {
    expect(holderOf({}, null, "component:runner")).toBeNull();
    expect(holderOf({ priority: "high" }, null, null)).toBeNull();
    expect(holderOf({ claimed_by: "Not A Name!" }, null, null)).toBeNull();
    expect(holderOf({ claimed_by: null }, { item: "completed" }, null)).toBe(
      null,
    );
    expect(holderOf({}, null, "person:runner/ana")).toBeNull();
  });
});

describe("stateOf", () => {
  const ended = (ending: string | null) =>
    attempt("i", 1, at(1), ending === null ? null : at(2), ending);
  test("running, completed, retried when the item went on, failed otherwise", () => {
    expect(stateOf(ended(null), false, "claimed")).toBe("running");
    expect(stateOf(ended("completed"), false, "completed")).toBe("completed");
    expect(stateOf(ended("lease-expired"), true, "completed")).toBe("retried");
    expect(stateOf(ended("failed"), false, "waiting")).toBe("retried");
    expect(stateOf(ended("failed"), false, "given-up")).toBe("failed");
  });
});

describe("packLanes", () => {
  const span = (
    key: string,
    start: number,
    end: number,
    place: string | null = null,
    group = "g",
  ) => ({ key, group, place, start, end });

  test("keeps a run in its place's lane when free, else the first free lane", () => {
    const lanes = packLanes([
      span("a", 0, 10_000, "2"),
      span("b", 0, 10_000, "2"),
      span("c", 5_000, 8_000, null),
      span("d", 12_000, 20_000, "2"),
    ]);
    expect(Object.fromEntries(lanes)).toEqual({ a: 2, b: 0, c: 1, d: 2 });
  });

  test("never overlaps two runs in one lane of a group, whatever the input order", () => {
    const spans = Array.from({ length: 150 }, (_, i) =>
      span(
        `r${i}`,
        (i * 7919) % 60_000,
        ((i * 7919) % 60_000) + 250 + ((i * 31) % 9_000),
        String(i % 5),
        i % 2 ? "runner-a" : "runner-b",
      ),
    );
    const lanes = packLanes(spans.toReversed());
    expect(packLanes(spans)).toEqual(lanes);
    for (const a of spans)
      for (const b of spans)
        if (
          a.key < b.key &&
          a.group === b.group &&
          lanes.get(a.key) === lanes.get(b.key)
        )
          expect(a.end <= b.start || b.end <= a.start).toBe(true);
  });

  test("instant runs are markers: in the first free lane, keeping it free", () => {
    const lanes = packLanes([
      span("long", 0, 10_000, "0"),
      span("a", 100, 110),
      span("b", 120, 125),
      span("c", 200, 5_000, null),
      span("full", 300, 9_000, null),
      span("d", 400, 405),
    ]);
    expect(Object.fromEntries(lanes)).toEqual({
      long: 0,
      a: 1,
      b: 1,
      c: 1,
      full: 2,
      d: 3,
    });
  });

  test("places in separate groups never share lanes", () => {
    const lanes = packLanes([
      span("a", 0, 10, "0", "runner-a"),
      span("b", 0, 10, "0", "runner-b"),
    ]);
    expect(Object.fromEntries(lanes)).toEqual({ a: 0, b: 0 });
  });
});

describe("timelineOf", () => {
  const sizes = new Map([["sha256:out", 139]]);

  test("today: one Runner group, lanes from places, links from each retry", () => {
    const timeline = timelineOf({
      items: [
        item("note-1", { flowOrdinal: 1 }),
        item("note-2", { flowOrdinal: 2, state: "completed" }),
        item("gone", { flowOrdinal: 3, state: "given-up" }),
      ],
      attempts: [
        attempt("note-1", 1, at(1), at(2), "completed"),
        attempt("note-2", 1, at(1), at(3), "lease-expired"),
        attempt("note-2", 2, at(3), at(4), "completed"),
        attempt("gone", 1, at(5), at(5, 1), "failed"),
      ],
      runFacts: [
        facts("note-1", 1, {
          place: "0",
          ended: {
            result: {
              durationMs: 60_000,
              usage: { inputTokens: 9_800, outputTokens: 67 },
              output: { files: [{ path: "note.md", hash: "sha256:out" }] },
              evidence: { messages: "sha256:ev" },
            },
          },
        }),
        facts("note-2", 1, { place: "0" }),
        facts("note-2", 2, { place: "0" }),
        facts("gone", 1, { problems: ["skill missing"] }),
      ],
      sizes,
      now,
    });
    expect(timeline.byRunner).toBe(false);
    expect(timeline.groups).toEqual([
      { id: unnamedGroup, name: "Runner", lanes: 2 },
    ]);
    expect(
      timeline.runs.map((run) => [run.name, run.attempt, run.state, run.lane]),
    ).toEqual([
      ["Short note 1", 1, "completed", 0],
      ["Short note 2", 1, "retried", 1],
      ["Short note 2", 2, "completed", 0],
      ["Short note 3", 1, "failed", 0],
    ]);
    const [first] = timeline.runs;
    expect(first).toMatchObject({
      inputTokens: 9_800,
      outputTokens: 67,
      durationMs: 60_000,
      model: "glm-5.3-flash",
      outputs: [{ path: "note.md", hash: "sha256:out", size: 139 }],
      evidence: [
        { path: "evidence/messages.json", hash: "sha256:ev", size: null },
      ],
    });
    expect(timeline.runs.at(-1)?.problems).toEqual(["skill missing"]);
    expect(timeline.links).toEqual([
      { from: "note-2#1", to: "note-2#2", crossGroup: false },
    ]);
  });

  test("lights up a group per Runner as soon as the database names holders", () => {
    const timeline = timelineOf({
      items: [item("a", { state: "completed" }), item("b", { flowOrdinal: 2 })],
      attempts: [
        attempt("a", 1, at(1), at(3), "lease-expired", {
          claimed_by: "runner-a",
        }),
        attempt("a", 2, at(3), at(4), "completed", { claimed_by: "runner-b" }),
        attempt("b", 1, at(1), at(2), "completed"),
      ],
      runFacts: [],
      sizes,
      now,
    });
    expect(timeline.byRunner).toBe(true);
    expect(timeline.groups.map((group) => [group.id, group.name])).toEqual([
      ["runner-a", "Runner-a"],
      ["runner-b", "Runner-b"],
      [unnamedGroup, "Unnamed Runner"],
    ]);
    expect(timeline.links).toEqual([
      { from: "a#1", to: "a#2", crossGroup: true },
    ]);
  });

  test("a running attempt reaches now, and one past its lease says so", () => {
    const timeline = timelineOf({
      items: [item("r", { state: "claimed" })],
      attempts: [
        { ...attempt("r", 1, at(28), null, null), leaseEndsAt: at(29) },
      ],
      runFacts: [],
      sizes,
      now,
    });
    expect(timeline.runs[0]).toMatchObject({
      state: "running",
      end: null,
      leaseExpired: true,
    });
  });

  test("attempts of items the board did not read, odd payloads and no data stay out or blank", () => {
    const timeline = timelineOf({
      items: [item("x", { payload: "not an object", flowOrdinal: 0 })],
      attempts: [
        attempt("x", 1, at(1), at(2), "completed"),
        attempt("unknown", 1, at(1), at(2), "completed"),
      ],
      runFacts: [
        facts("x", 1, {
          ended: {
            result: {
              output: { files: [{ path: 3 }, "x", null] },
              usage: { inputTokens: "9" },
            },
          },
          problems: "not a list",
        }),
      ],
      sizes,
      now,
    });
    expect(timeline.runs).toHaveLength(1);
    expect(timeline.runs[0]).toMatchObject({
      name: "Session run 1",
      skill: null,
      outputs: [],
      inputs: [],
      inputTokens: null,
      problems: [],
    });
    const empty = timelineOf({
      items: [],
      attempts: [],
      runFacts: [],
      sizes,
      now,
    });
    expect(empty).toEqual({
      runs: [],
      groups: [{ id: unnamedGroup, name: "Runner", lanes: 1 }],
      links: [],
      byRunner: false,
    });
  });

  test("inputs come from the item's versions with their stored sizes", () => {
    const timeline = timelineOf({
      items: [
        item("i", {
          payload: {
            versions: [
              {
                name: "brief",
                files: [{ path: "brief.md", hash: "sha256:out" }],
              },
            ],
          },
        }),
      ],
      attempts: [attempt("i", 1, at(1), at(2), "completed")],
      runFacts: [],
      sizes,
      now,
    });
    expect(timeline.runs[0]?.inputs).toEqual([
      { path: "brief.md", hash: "sha256:out", size: 139 },
    ]);
  });
});

describe("the model a run ran on and its fallback (specs/018-workspace-models)", () => {
  const ended = (ran: unknown) => ({
    attempt: 1,
    ending: "result",
    result: { outcome: "succeeded", ...(ran === undefined ? {} : { ran }) },
  });
  const moved = {
    runId: "r",
    attempt: 1,
    from: { model: "openrouter/anthropic/claude-haiku-5.5", thinking: "low" },
    to: { model: "opencode-go/claude-haiku-5-5", thinking: "low" },
    reason: "usage-limit",
    error: { type: "provider.quota", status: 429, message: "limit" },
  };
  const runOf = (over: Partial<RunFactsRow>, endedAt: string | null = at(2)) =>
    timelineOf({
      items: [item("a")],
      attempts: [
        attempt("a", 1, at(1), endedAt, endedAt === null ? null : "completed"),
      ],
      runFacts: [facts("a", 1, over)],
      sizes: new Map(),
      now,
    }).runs[0];

  test("the model is the result's ran.model, else the request's", () => {
    expect(
      runOf({
        ended: ended({
          model: "opencode-go/claude-haiku-5-5",
          thinking: "low",
          fallback: null,
        }),
      })?.model,
    ).toBe("opencode-go/claude-haiku-5-5");
    expect(runOf({ ended: ended(null) })?.model).toBe("glm-5.3-flash");
    expect(runOf({ ended: ended(undefined) })?.model).toBe("glm-5.3-flash");
    expect(runOf({})?.model).toBe("glm-5.3-flash");
    expect(ranModelOf({ ran: { model: "  " } })).toBeNull();
  });

  test("a result whose ran fell back marks the run with its reason and the models from its fact", () => {
    const run = runOf({
      ended: ended({
        model: "opencode-go/claude-haiku-5-5",
        thinking: "low",
        fallback: "usage-limit",
      }),
      fallback: moved,
    });
    expect(run?.fallback).toEqual({
      reason: "usage-limit",
      text: "usage limit · openrouter/anthropic/claude-haiku-5.5 → opencode-go/claude-haiku-5-5",
    });
  });

  test("a run still running, or ended with no result, is marked from its run.model-fallback fact", () => {
    expect(runOf({ fallback: moved }, null)?.fallback?.reason).toBe(
      "usage-limit",
    );
    expect(
      runOf({ ended: { attempt: 1, ending: "abandoned" }, fallback: moved })
        ?.fallback?.reason,
    ).toBe("usage-limit");
  });

  test("a run that did not fall back carries no mark", () => {
    expect(
      runOf({
        ended: ended({ model: "x/y", thinking: null, fallback: null }),
      })?.fallback,
    ).toBeNull();
    expect(runOf({})?.fallback).toBeNull();
    expect(fallbackOf(null, { reason: 7 })).toBeNull();
  });

  test("the result's reason wins over the fact's; models are shown as far as they are known", () => {
    expect(
      fallbackOf(
        { ran: { model: "b/m", thinking: null, fallback: "rate-limit" } },
        { ...moved, reason: "usage-limit" },
      )?.reason,
    ).toBe("rate-limit");
    expect(
      fallbackOf(
        { ran: { model: "b/m", thinking: null, fallback: "rate-limit" } },
        null,
      ),
    ).toEqual({ reason: "rate-limit", text: "rate limit · to b/m" });
    expect(fallbackOf(null, { reason: "credential-refused" })).toEqual({
      reason: "credential-refused",
      text: "credential refused",
    });
  });

  test("each reason reads as words, an unknown one with dashes as spaces", () => {
    expect(
      [
        "credential-refused",
        "usage-limit",
        "rate-limit",
        "provider-unavailable",
        "brand-new-reason",
      ].map(fallbackLabel),
    ).toEqual([
      "credential refused",
      "usage limit",
      "rate limit",
      "provider unavailable",
      "brand new reason",
    ]);
  });
});

import { describe, expect, test } from "bun:test";
import type { FactRow, WorkItemRow } from "../../src/domain/rows.ts";
import { studioNamesOf, studioStoryOf } from "../../src/domain/studio-facts.ts";
import type { TimelineRun } from "../../src/domain/timeline.ts";
import {
  factMatches,
  filterOptions,
  isFiltering,
  matches,
  noFilter,
  searchable,
  ticksOf,
  tilesOf,
} from "../../src/domain/view.ts";

const base = Date.parse("2026-12-07T22:00:00.000Z");
const iso = (seconds: number) => new Date(base + seconds * 1000).toISOString();

const run = (over: Partial<TimelineRun>): TimelineRun => ({
  key: "i#1",
  itemId: "30a8fe20-1b44-4559-b7b0-34a24b145312",
  attempt: 1,
  attempts: 1,
  name: "Short note 22",
  label: "Short note",
  ordinal: 22,
  skill: "short-note",
  model: null,
  fallback: null,
  instructions: null,
  flowRun: "example-flow-run-22",
  artifact: "f1000001-0000-4000-8000-000000000001",
  itemState: "completed",
  group: "runner",
  holder: null,
  place: "0",
  lane: 0,
  start: iso(0),
  end: iso(10),
  leaseEndsAt: iso(120),
  leaseExpired: false,
  state: "completed",
  ending: "completed",
  diagnostic: null,
  inputTokens: null,
  outputTokens: null,
  durationMs: null,
  outputs: [],
  inputs: [],
  evidence: [],
  problems: [],
  steps: [],
  ...over,
});

describe("matches", () => {
  test("no filter keeps everything", () => {
    expect(isFiltering(noFilter)).toBe(false);
    expect(matches(run({}), noFilter)).toBe(true);
  });

  test("every part must pass: state, group, skill and flow run", () => {
    const r = run({ state: "retried", group: "runner-a" });
    expect(matches(r, { ...noFilter, states: ["retried", "failed"] })).toBe(
      true,
    );
    expect(matches(r, { ...noFilter, states: ["completed"] })).toBe(false);
    expect(matches(r, { ...noFilter, groups: ["runner-b"] })).toBe(false);
    expect(matches(r, { ...noFilter, skill: "html-page" })).toBe(false);
    expect(matches(r, { ...noFilter, flowRun: "example-flow-run-22" })).toBe(
      true,
    );
    expect(
      matches(r, { ...noFilter, states: ["retried"], flowRun: "other" }),
    ).toBe(false);
  });

  test("search finds a name without case or accents, an item id or a flow run", () => {
    const r = run({ name: "Résumé 22" });
    for (const query of ["resume 22", "  RESUME ", "30a8fe20", "flow-run-22"])
      expect(matches(r, { ...noFilter, query })).toBe(true);
    expect(matches(r, { ...noFilter, query: "dragonite" })).toBe(false);
    expect(isFiltering({ ...noFilter, query: "   " })).toBe(false);
    expect(searchable("Façade")).toBe("facade");
  });
});

describe("artifact and fact filters", () => {
  const artifact = "f1000001-0000-4000-8000-000000000001";
  const fact = (over: Partial<FactRow>): FactRow => ({
    order: "1",
    id: "f1",
    type: "version.approved",
    version: 1,
    time: iso(20),
    producer: "studio",
    actorKind: "person",
    actorId: "mina",
    artifact,
    artifactVersion: "example-flow-run-22/frame/1",
    flowRun: "example-flow-run-22",
    causedBy: null,
    payload: { step: "frame", number: 1, roles: [], counts: true },
    ...over,
  });
  const names = studioNamesOf([], []);

  test("a run passes an artifact filter only with its artifact, and search finds it", () => {
    expect(matches(run({}), { ...noFilter, artifact })).toBe(true);
    expect(matches(run({}), { ...noFilter, artifact: "other" })).toBe(false);
    expect(isFiltering({ ...noFilter, artifact })).toBe(true);
    expect(matches(run({}), { ...noFilter, query: "f1000001" })).toBe(true);
  });

  test("a fact with a run follows the run", () => {
    const f = fact({ producer: "runner", type: "run.finished" });
    expect(
      factMatches(f, run({ state: "failed" }), null, {
        ...noFilter,
        states: ["completed"],
      }),
    ).toBe(false);
    expect(
      factMatches(f, run({}), null, { ...noFilter, states: ["completed"] }),
    ).toBe(true);
  });

  test("a fact without a run passes by its flow run, artifact and words, never by state, Runner or skill", () => {
    const f = fact({});
    const story = studioStoryOf(f, names);
    expect(
      factMatches(f, undefined, story, {
        ...noFilter,
        flowRun: "example-flow-run-22",
      }),
    ).toBe(true);
    expect(
      factMatches(f, undefined, story, { ...noFilter, flowRun: "other" }),
    ).toBe(false);
    expect(factMatches(f, undefined, story, { ...noFilter, artifact })).toBe(
      true,
    );
    expect(
      factMatches(f, undefined, story, { ...noFilter, artifact: "other" }),
    ).toBe(false);
    for (const query of ["MINA approved", "frame", "f1000001", "flow-run-22"])
      expect(factMatches(f, undefined, story, { ...noFilter, query })).toBe(
        true,
      );
    expect(
      factMatches(f, undefined, story, { ...noFilter, query: "dragonite" }),
    ).toBe(false);
    expect(
      factMatches(f, undefined, story, { ...noFilter, states: ["completed"] }),
    ).toBe(false);
    expect(
      factMatches(f, undefined, story, { ...noFilter, groups: ["runner-a"] }),
    ).toBe(false);
    expect(
      factMatches(f, undefined, story, { ...noFilter, skill: "frame-bet" }),
    ).toBe(false);
  });

  test("a search finds a fact tied to a run by its own words, and the run's other filters still apply", () => {
    const f = fact({});
    const story = studioStoryOf(f, names);
    for (const query of ["mina approved", "frame", "Short note 22"])
      expect(factMatches(f, run({}), story, { ...noFilter, query })).toBe(true);
    expect(
      factMatches(f, run({}), story, { ...noFilter, query: "dragonite" }),
    ).toBe(false);
    expect(
      factMatches(f, run({ state: "failed" }), story, {
        ...noFilter,
        states: ["completed"],
        query: "mina approved",
      }),
    ).toBe(false);
  });

  test("the options list flow runs and artifacts newest first with readable labels", () => {
    const started = fact({
      order: "2",
      type: "flow-run.started",
      flowRun: "bfa097c5-9d67-4c76-8bb5-f489c915da1d",
      artifact,
      time: iso(30),
      payload: { flow: { id: "bet", name: "Bet", version: 1 } },
    });
    const options = filterOptions(
      [run({})],
      [started, fact({ flowRun: null, artifact: null })],
      studioNamesOf([], [started]),
    );
    expect(options.flowRuns).toEqual([
      { id: "bfa097c5-9d67-4c76-8bb5-f489c915da1d", label: "Bet · bfa097c5" },
      { id: "example-flow-run-22", label: "Short note · example-flow-run-22" },
    ]);
    expect(options.artifacts).toEqual([
      { id: artifact, label: "f1000001 · Short note, Bet" },
    ]);
  });
});

describe("tilesOf", () => {
  const groups = [
    { id: "runner-a", lanes: 5 },
    { id: "runner-b", lanes: 5 },
  ];
  const waiting = (enqueued: number): WorkItemRow => ({
    seq: "1",
    id: `w${enqueued}`,
    type: "session.run",
    producer: "studio",
    actorId: "studio",
    artifact: null,
    flowRun: null,
    causedBy: null,
    payload: null,
    enqueuedAt: iso(enqueued),
    state: "waiting",
    attempt: 0,
    failedAttempts: 0,
    leaseEndsAt: null,
    flowOrdinal: 1,
  });

  test("count running per group, the queue's oldest wait and what ended in the window", () => {
    const runs = [
      run({
        key: "a#1",
        itemId: "a",
        state: "running",
        end: null,
        group: "runner-a",
      }),
      run({ key: "b#1", itemId: "b", start: iso(100), end: iso(110) }),
      run({ key: "c#1", itemId: "c", start: iso(100), end: iso(130) }),
      run({
        key: "d#1",
        itemId: "d",
        state: "retried",
        group: "runner-a",
        start: iso(140),
        end: iso(150),
      }),
      run({
        key: "d#2",
        itemId: "d",
        attempt: 2,
        state: "failed",
        group: "runner-b",
        start: iso(150),
        end: iso(151),
      }),
      run({ key: "old#1", itemId: "old", start: iso(-9000), end: iso(-8000) }),
    ];
    const tiles = tilesOf(
      runs,
      groups,
      [waiting(170), waiting(190)],
      base + 200_000,
      900_000,
    );
    expect(tiles).toEqual({
      running: 1,
      lanes: 10,
      byGroup: [
        { group: "runner-a", running: 1, lanes: 5 },
        { group: "runner-b", running: 0, lanes: 5 },
      ],
      waiting: 2,
      oldestWaitingMs: 30_000,
      completed: 2,
      averageMs: 20_000,
      failed: 1,
      retried: 1,
      givenUp: 1,
      failovers: 1,
    });
  });

  test("an empty board has no averages and no oldest wait", () => {
    const tiles = tilesOf([], [], [], base, 60_000);
    expect(tiles.averageMs).toBeNull();
    expect(tiles.oldestWaitingMs).toBeNull();
    expect(tiles.lanes).toBe(0);
  });
});

describe("ticksOf", () => {
  test("picks a step that keeps ticks apart and lands on round local times", () => {
    const hour = 3_600_000;
    const { step, ticks } = ticksOf(base, base + hour, 1200, 100, -3 * hour);
    expect(step).toBe(300_000);
    expect(ticks).toHaveLength(13);
    expect(
      ticks.filter((tick) => tick.major).map((tick) => tick.time - base),
    ).toEqual([0, 1_500_000, 3_000_000]);
    const wide = ticksOf(base, base + hour, 3000, 100, 0);
    expect(wide.step).toBe(120_000);
  });

  test("a zero or reversed span and a tiny axis still give a bounded list", () => {
    expect(ticksOf(base, base, 1000, 100, 0).ticks.length).toBeLessThanOrEqual(
      1,
    );
    expect(ticksOf(base, base - 1000, 1000, 100, 0).ticks).toEqual([]);
    const huge = ticksOf(base, base + 365 * 86_400_000, 10, 1, 0);
    expect(huge.step).toBe(21_600_000);
    expect(huge.ticks.length).toBeLessThanOrEqual(500);
  });
});

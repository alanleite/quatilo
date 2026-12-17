import { expect, test } from "bun:test";
import {
  describeArtifactEvent,
  emptyEvents,
  eventTime,
  executionProgress,
  reduceArtifactEvent,
  safeEventUrl,
  timelineSections,
} from "../../src/domain/artifact-events.ts";
import { reopenEvents } from "../../src/testing/fixtures.ts";

test("events advance in order, ignore repeats and show failures", () => {
  const event = {
    position: "3",
    type: "execution-step.ended",
    time: "2026-12-08T10:00:00Z",
    artifact: "artifact",
    step: "test",
    start: 1,
    outcome: "failed",
    need: null,
  } as const;
  const state = reduceArtifactEvent(emptyEvents, event);
  expect(state.position).toBe("3");
  expect(reduceArtifactEvent(state, event)).toBe(state);
  expect(describeArtifactEvent(event)).toBe("test: failed");
  expect(describeArtifactEvent({ ...event, start: 2 })).toBe("test: failed");
});

test("generated library files are described by round and name without hashes", () => {
  const event = {
    position: "1",
    type: "artifact-file.added",
    time: "2026-12-14T10:00:00Z",
    artifact: "a",
    file: "file-id",
    name: "result.txt",
    step: "draft",
    round: "round-id",
    hash: "sha256:secret",
  };
  expect(describeArtifactEvent(event)).toBe(
    "Round round-id added result.txt to the file library",
  );
  expect(describeArtifactEvent({ ...event, name: null, round: null })).toBe(
    "A round added a file to the file library",
  );
});

test("PR links require a valid web URL without credentials", () => {
  expect(safeEventUrl("https://example.com/pull/42")).toBe(
    "https://example.com/pull/42",
  );
  for (const value of [
    "javascript:alert(1)",
    "data:text/html,x",
    "/relative",
    "https://user:pass@example.com",
    null,
  ]) {
    expect(safeEventUrl(value)).toBeNull();
  }
});

test("Runner PR and review wait appear in their execution and clear on end", () => {
  const base = { time: "2026-12-09T10:00:00Z", artifact: "a" };
  const events = [
    {
      ...base,
      position: "1",
      type: "execution-run.started",
      executionRun: "exec",
      execution: { name: "Build" },
    },
    {
      ...base,
      position: "2",
      type: "execution-step.started",
      executionRun: "exec",
      step: "build",
      start: 1,
      workItem: "work",
    },
    {
      ...base,
      position: "3",
      type: "run.pull-request-ready",
      runId: "work",
      service: "api",
      number: 1,
      url: "https://github.com/x/y/pull/1",
    },
    {
      ...base,
      position: "4",
      type: "execution-step.started",
      executionRun: "exec",
      step: "merge",
      start: 2,
    },
    {
      ...base,
      position: "5",
      type: "execution-review.wait-changed",
      executionRun: "exec",
      waiting: true,
    },
  ] as const;
  expect(executionProgress(events)[0]).toMatchObject({
    status: "Waiting for review approval",
    prs: [{ type: "run.pull-request-ready", number: 1 }],
  });
  expect(
    describeArtifactEvent({
      ...base,
      position: "6",
      type: "execution-review.wait-changed",
      executionRun: "exec",
      waiting: false,
    }),
  ).toBe("Review wait ended");
  expect(
    executionProgress([
      ...events,
      {
        ...base,
        position: "6",
        type: "execution-step.ended",
        executionRun: "exec",
        step: "build",
        start: 1,
        outcome: "done",
      },
    ])[0]?.status,
  ).toBe("Waiting for review approval");
  const merged = {
    ...base,
    position: "5",
    type: "pull-request.merged",
    executionRun: "exec",
    service: "api",
    repository: "https://github.com/x/y",
    number: 1,
    url: "https://github.com/x/y/pull/1",
  };
  expect(executionProgress([...events, merged])[0]?.prs).toEqual([merged]);
  expect(
    executionProgress([
      ...events,
      {
        ...base,
        position: "5",
        type: "execution-run.cancelled",
        executionRun: "exec",
        kind: "failed",
      },
    ])[0]?.status,
  ).toContain("Cancelled");
});

test("partial history keeps unknown events and does not invent execution or flow names", () => {
  const events = [
    {
      position: "1",
      type: "execution-step.ended",
      time: "bad",
      artifact: "a",
      executionRun: "unknown-run",
      step: "test",
      start: 1,
      outcome: "needs",
      need: "decision",
    },
    {
      position: "2",
      type: "unknown.event",
      time: "bad",
      artifact: "a",
      flowRun: "flow-id",
      step: "draft",
    },
  ] as const;
  expect(executionProgress(events)[0]).toMatchObject({
    label: "Unknown execution · unknown-",
    status: "Unknown",
    steps: [{ name: "test", status: "needs · decision", attempt: null }],
  });
  expect(timelineSections(events)[1]?.label).toContain("Unknown flow");
  expect(describeArtifactEvent(events[1])).toBe("unknown.event");
});

test("execution progress keeps distinct runs and the newest attempt as events arrive", () => {
  const base = { time: "2026-12-08T10:00:00Z", artifact: "a" };
  const events = [
    {
      ...base,
      position: "1",
      type: "execution-run.started",
      executionRun: "12345678-1",
      execution: { name: "Build" },
    },
    {
      ...base,
      position: "2",
      type: "execution-run.started",
      executionRun: "12345678-2",
      execution: { name: "Build" },
    },
    {
      ...base,
      position: "3",
      type: "execution-step.started",
      executionRun: "12345678-1",
      step: "test",
      start: 2,
    },
    {
      ...base,
      position: "4",
      type: "execution-step.ended",
      executionRun: "12345678-1",
      step: "test",
      start: 1,
      outcome: "done",
    },
    {
      ...base,
      position: "5",
      type: "execution-run.cancelled",
      executionRun: "12345678-1",
      kind: "needs",
      need: "decision",
    },
  ] as const;
  const state = events.reduce(reduceArtifactEvent, emptyEvents);
  const runs = executionProgress(state.events);
  expect(runs).toHaveLength(2);
  expect(runs[0]?.label).not.toBe(runs[1]?.label);
  expect(runs[0]?.steps[0]).toMatchObject({
    name: "test",
    attempt: null,
    status: "started",
  });
  expect(runs[0]?.status).toContain("needs");
  expect(
    executionProgress(reduceArtifactEvent(state, events[4]).events),
  ).toEqual(runs);
});

test("step attempts count their own starts rather than the execution ordinal", () => {
  const base = {
    time: "2026-12-08T10:00:00Z",
    artifact: "a",
    executionRun: "run",
    type: "execution-step.started",
  };
  const events = [
    { ...base, position: "1", step: "build", start: 1 },
    { ...base, position: "2", step: "test", start: 2 },
    { ...base, position: "3", step: "build", start: 3 },
    { ...base, position: "4", step: "test", start: 4 },
    { ...base, position: "5", step: "merge", start: 5 },
  ];
  expect(executionProgress(events)[0]?.steps).toEqual([
    { name: "build", attempt: 2, status: "started" },
    { name: "test", attempt: 2, status: "started" },
    { name: "merge", attempt: 1, status: "started" },
  ]);
});

test("conflicting starts cannot establish a step attempt, and returns remain recorded", () => {
  const base = {
    time: "2026-12-08T10:00:00Z",
    artifact: "a",
    executionRun: "run",
  };
  const events = [
    {
      ...base,
      position: "1",
      type: "execution-step.started",
      step: "build",
      start: 1,
    },
    {
      ...base,
      position: "2",
      type: "execution-step.started",
      step: "test",
      start: 1,
    },
    {
      ...base,
      position: "3",
      type: "execution-step.sent-back",
      from: "test",
      to: "build",
      returns: 1,
      max: 3,
    },
  ] as const;
  expect(
    executionProgress(events)[0]?.steps.map((step) => step.attempt),
  ).toEqual([null, null]);
  expect(describeArtifactEvent(events[2])).toBe("test returned to build (1/3)");
});

test("timeline retains interleaved sections and formats time without guessing", () => {
  const base = { time: "2026-12-08T10:00:00Z", artifact: "a" };
  const events = [
    {
      ...base,
      position: "1",
      type: "flow-run.started",
      flowRun: "flow1",
      flow: { name: "Idea" },
      person: "ana",
    },
    {
      ...base,
      position: "2",
      type: "version.recorded",
      flowRun: "flow1",
      step: "draft",
      number: 1,
    },
    {
      ...base,
      position: "3",
      type: "execution-run.finished",
      executionRun: "x",
    },
    {
      ...base,
      position: "4",
      type: "step.finished",
      flowRun: "flow1",
      step: "draft",
    },
  ] as const;
  const sections = timelineSections(events);
  expect(sections.map((s) => s.events.map((e) => e.position))).toEqual([
    ["1"],
    ["2"],
    ["3"],
    ["4"],
  ]);
  expect(sections[0]?.label).toContain("Idea");
  expect(eventTime(base.time, Date.parse("2026-12-08T10:02:00Z"))).toContain(
    "2 min ago",
  );
  expect(eventTime("invalid", 0)).toBe("Unknown time");
  expect(eventTime(base.time, 0)).toContain("just now");
  expect(eventTime(base.time, Date.parse("2026-12-08T10:00:59Z"))).toContain(
    "just now",
  );
  expect(eventTime(base.time, Date.parse("2026-12-08T13:00:00Z"))).toContain(
    "3 hr ago",
  );
  expect(eventTime(base.time, Date.parse("2026-12-10T10:00:00Z"))).toContain(
    "2 d ago",
  );
});

test("partial PR identity never merges different services or unidentified PRs", () => {
  const base = {
    time: "2026-12-08T10:00:00Z",
    artifact: "a",
    executionRun: "run",
    type: "pull-request.branch-updated",
    number: 42,
  };
  const events = [
    { ...base, position: "1", service: "api" },
    { ...base, position: "2", service: "web" },
    { ...base, position: "3", service: "api", type: "pull-request.merged" },
    { ...base, position: "4" },
    { ...base, position: "5" },
  ];
  expect(
    executionProgress(events)[0]?.prs.map((event) => event.position),
  ).toEqual(["2", "3", "4", "5"]);
});

test("an ambiguous work item never assigns a pull request to an execution", () => {
  const base = { time: "2026-12-08T10:00:00Z", artifact: "a" };
  const events = [
    {
      ...base,
      position: "1",
      type: "execution-step.started",
      executionRun: "one",
      step: "build",
      start: 1,
      workItem: "same",
    },
    {
      ...base,
      position: "2",
      type: "execution-step.started",
      executionRun: "two",
      step: "build",
      start: 1,
      workItem: "same",
    },
    {
      ...base,
      position: "3",
      type: "run.pull-request-ready",
      runId: "same",
      service: "web",
      number: 1,
    },
  ];
  const runs = executionProgress(events);
  expect(runs.find((run) => run.id === "one")?.prs).toEqual([]);
  expect(runs.find((run) => run.id === "two")?.prs).toEqual([]);
  expect(runs.find((run) => run.id === "")?.prs).toHaveLength(1);
});

test("run state follows its latest observed lifecycle event", () => {
  const base = {
    time: "2026-12-08T10:00:00Z",
    artifact: "a",
    executionRun: "run",
  };
  const started = {
    ...base,
    position: "1",
    type: "execution-run.started",
    execution: { name: "Build" },
  };
  expect(executionProgress([started])[0]?.status).toBe("Running");
  expect(
    executionProgress([
      started,
      { ...base, position: "2", type: "execution-run.finished" },
    ])[0]?.status,
  ).toBe("Finished");
  expect(
    executionProgress([
      started,
      {
        ...base,
        position: "2",
        type: "execution-run.stopped",
        kind: "merge-unknown",
      },
    ])[0]?.status,
  ).toBe("Stopped · merge-unknown");
});

test("malformed attempt numbers are not displayed as real attempts", () => {
  for (const start of [-2, 1.5, 0]) {
    const event = {
      position: "1",
      time: "now",
      artifact: "a",
      executionRun: "run",
      type: "execution-step.started",
      step: "test",
      start,
    };
    expect(executionProgress([event])[0]?.steps[0]?.attempt).toBeNull();
  }
});

test("unknown flow names remain distinct and execution steps have generic context", () => {
  const base = { time: "2026-12-08T10:00:00Z", artifact: "a" };
  const events = [
    {
      ...base,
      position: "1",
      type: "step.finished",
      flowRun: "12345678-a",
      step: "plan",
    },
    {
      ...base,
      position: "2",
      type: "step.finished",
      flowRun: "12345678-b",
      step: "plan",
    },
    { ...base, position: "3", type: "execution-step.started", step: "build" },
    { ...base, position: "4", type: "execution-step.started", step: "test" },
  ];
  const sections = timelineSections(events);
  expect(sections[0]?.label).not.toBe(sections[1]?.label);
  expect(sections[2]?.label).toBe("Other activity");
  expect(sections[2]?.events).toHaveLength(2);
});

test("a request to run again is described with its person and leaves the run's status as its end gave it (specs/036-rerun-execution)", () => {
  const event = (position: number, type: string, extra = {}) => ({
    position: String(position),
    type,
    time: "2026-12-10T10:00:00Z",
    artifact: "a",
    executionRun: "run-1",
    ...extra,
  });
  const requested = event(3, "execution-run.restart-requested", {
    person: "caio",
    mode: "from-scratch",
  });
  expect(describeArtifactEvent(requested)).toBe(
    "caio: asked to run the execution again from scratch",
  );
  const [run] = executionProgress([
    event(1, "execution-run.started", {
      execution: { id: "implement", name: "Implement", version: 1 },
    }),
    event(2, "execution-run.cancelled", { kind: "failed" }),
    requested,
  ]);
  expect(run?.status).toBe("Cancelled · failed");
});

test("archiving and unarchiving read as who did it (specs/037-artifact-archive)", () => {
  const base = {
    position: "1",
    time: "2026-12-10T12:00:00Z",
    artifact: "a",
    person: "ana",
  };
  expect(describeArtifactEvent({ ...base, type: "artifact.archived" })).toBe(
    "ana: archived the artifact",
  );
  expect(
    describeArtifactEvent({
      ...base,
      type: "artifact.unarchived",
      person: "bea",
    }),
  ).toBe("bea: brought the artifact back from the archive");
});

test("a tag change names what the flow added and removed (specs/109-artifact-tags)", () => {
  const event = {
    position: "4",
    type: "artifact.tags-changed",
    time: "2026-12-15T10:00:00Z",
    artifact: "a",
    flowRun: "run",
    flow: "plan",
    added: ["draft", "long-term-plan"],
    removed: [],
    tags: ["draft", "long-term-plan"],
  } as const;
  expect(describeArtifactEvent(event)).toBe("tags +draft +long-term-plan");
  expect(
    describeArtifactEvent({
      ...event,
      step: "spec",
      added: ["approved"],
      removed: ["draft"],
    }),
  ).toBe("spec: tags +approved −draft");
});

test("a reopening reads as who reopened which version, the approvals lost, and the pull request closed (specs/110-reopen-step)", () => {
  const lines = reopenEvents.map(describeArtifactEvent);
  expect(lines).toEqual([
    "bea: reopened version 2 of shape",
    "shape: version 2 lost its approval (approved by ana, bea)",
    "bea: Flow Idea started",
    "api: PR #12 closed after a reopening · branch deleted",
    "ana: shape: version 3 approved",
  ]);
  const [, lost, , pull] = reopenEvents;
  if (lost === undefined || pull === undefined) throw new Error("fixture");
  expect(describeArtifactEvent({ ...lost, approvals: [] })).toBe(
    "shape: version 2 lost its approval",
  );
  expect(describeArtifactEvent({ ...lost, approvals: "broken" })).toBe(
    "shape: version 2 lost its approval",
  );
  expect(describeArtifactEvent({ ...pull, branchDeleted: false })).toBe(
    "api: PR #12 closed after a reopening",
  );
  expect(
    timelineSections(reopenEvents).map((section) => section.events.length),
  ).toEqual([2, 1, 1, 1]);
  expect(executionProgress(reopenEvents).map((run) => run.prs.length)).toEqual([
    1,
  ]);
});

test("a pull request merged or closed outside Quatilo reads as such, with who when the code host says (specs/112-merged-outside)", () => {
  const pull = {
    position: "7",
    time: "2026-12-17T10:00:01.000Z",
    artifact: "a1",
    executionRun: "exec",
    service: "api",
    repository: "https://github.com/x/y.git",
    number: 4,
    url: "https://github.com/x/y/pull/4",
  } as const;
  expect(
    describeArtifactEvent({
      ...pull,
      type: "pull-request.merged",
      commit: "c0ffee",
      outside: { by: "rosa", at: "2026-12-17T10:00:00Z" },
    }),
  ).toBe("api: PR #4 merged outside Quatilo by rosa");
  expect(
    describeArtifactEvent({
      ...pull,
      type: "pull-request.merged",
      commit: "c0ffee",
      outside: { by: null, at: null },
    }),
  ).toBe("api: PR #4 merged outside Quatilo");
  expect(
    describeArtifactEvent({
      ...pull,
      type: "pull-request.merged",
      commit: "c",
    }),
  ).toBe("api: PR #4 merged");
  expect(
    describeArtifactEvent({
      ...pull,
      type: "pull-request.closed-outside",
      by: "tomas",
      at: null,
    }),
  ).toBe("api: PR #4 closed outside Quatilo by tomas");
  expect(
    describeArtifactEvent({
      ...pull,
      type: "pull-request.closed-outside",
      by: null,
      at: null,
    }),
  ).toBe("api: PR #4 closed outside Quatilo");
});

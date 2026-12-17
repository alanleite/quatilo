import { expect, test } from "bun:test";
import type { ArtifactEvent, Json } from "../../src/domain/api.ts";
import {
  endedText,
  executionEntries,
  mergeState,
  rerunAnswered,
  rerunCancelled,
  rerunClosed,
  rerunConfirmed,
  rerunOpened,
  rerunStatus,
  restartPending,
} from "../../src/domain/executions.ts";

const first = "11111111-1111-4111-8111-111111111111";
const second = "22222222-2222-4222-8222-222222222222";

const event = (
  position: number,
  type: string,
  fields: Readonly<Record<string, Json>> = {},
): ArtifactEvent => ({
  position: String(position),
  type,
  time: "2026-12-08T10:00:00Z",
  artifact: "artifact",
  ...fields,
});

const started = (position: number, run: string) =>
  event(position, "execution-run.started", {
    executionRun: run,
    execution: { name: "implement" },
  });

const rerun = [
  started(1, first),
  event(2, "execution-run.cancelled", {
    executionRun: first,
    kind: "limit",
    reason: "too many rounds",
    need: null,
  }),
  event(3, "execution-run.restart-requested", {
    executionRun: first,
    execution: "implement",
    mode: "from-scratch",
    person: "ana",
    note: "try again with the new plan",
  }),
  started(4, second),
];

test("execution shows the pending rollout reason until its check clears", () => {
  const hold = event(2, "execution-rollout.wait-changed", {
    executionRun: first,
    pending: {
      kind: "resource-check",
      reason: "a required rollout resource is absent",
    },
  });
  const events = [started(1, first), hold];
  expect(executionEntries(events)[0]?.ended).toContain(
    "a required rollout resource is absent",
  );
  expect(mergeState(events).kind).toBe("waiting");
  const cleared = [
    ...events,
    event(3, "execution-rollout.wait-changed", {
      executionRun: first,
      pending: null,
    }),
  ];
  expect(executionEntries(cleared)[0]?.ended).toBe("Running");
  expect(mergeState(cleared).kind).toBe("no-pull-request");
});

test("an external merge holds execution even when a merged pull is visible", () => {
  const events = [
    started(1, first),
    event(2, "pull-request.merged", { executionRun: first }),
    event(3, "execution-rollout.wait-changed", {
      executionRun: first,
      pending: {
        kind: "external-merge",
        reason: "an external merge had no checked intent",
      },
    }),
  ];
  expect(executionEntries(events)[0]?.ended).toContain(
    "an external merge had no checked intent",
  );
  expect(mergeState(events).kind).toBe("unknown");
});

test("the latest run comes first and open; earlier ones follow, newest first, closed", () => {
  const entries = executionEntries(rerun);
  expect(entries.map((e) => [e.run.id, e.open])).toEqual([
    [second, true],
    [first, false],
  ]);
});

test("each run says why it ended; a rerun says who ran it again, without the note", () => {
  const [latest, earlier] = executionEntries(rerun);
  expect(earlier?.ended).toBe("Cancelled by the limit");
  expect(latest?.ended).toBe("Running");
  expect(latest?.rerunBy).toBe("Run again by ana");
  expect(earlier?.rerunBy).toBeNull();
  for (const entry of executionEntries(rerun))
    expect(`${entry.ended} ${entry.rerunBy}`).not.toContain("try again");
});

test("an earlier run with no end of its own ended because it was run again", () => {
  const [, earlier] = executionEntries([
    started(1, first),
    event(2, "execution-run.restart-requested", {
      executionRun: first,
      execution: "implement",
      mode: "continue",
      person: "bea",
    }),
    started(3, second),
  ]);
  expect(earlier?.ended).toBe("Run again by bea");
});

test("other end reasons read as words; an unknown end says so", () => {
  expect(
    endedText([
      event(1, "execution-run.cancelled", {
        executionRun: first,
        kind: "nothing-to-merge",
        need: null,
      }),
    ]),
  ).toBe("Cancelled: nothing to merge");
  expect(
    endedText([
      event(1, "execution-run.cancelled", {
        executionRun: first,
        kind: "needs",
        need: "decision",
      }),
    ]),
  ).toBe("Cancelled: needs · decision");
  expect(
    endedText([
      event(1, "execution-run.stopped", {
        executionRun: first,
        kind: "partial-merge",
      }),
    ]),
  ).toBe("Stopped: partial merge");
  expect(
    endedText([event(1, "execution-run.finished", { executionRun: first })]),
  ).toBe("Finished");
  expect(endedText([])).toBe("Unknown");
});

const pr = (position: number, type: string) =>
  event(position, type, {
    executionRun: first,
    service: "github",
    repository: "quatilo",
    number: 7,
    url: "https://github.com/acme/quatilo/pull/7",
  });

test("the merge state comes from the activity", () => {
  expect(mergeState([started(1, first)]).text).toBe("No pull request yet");
  const open = [started(1, first), pr(2, "pull-request.branch-updated")];
  expect(mergeState(open)).toEqual({
    kind: "waiting",
    text: "Waiting for approval on GitHub",
    url: "https://github.com/acme/quatilo/pull/7",
  });
  expect(mergeState([...open, pr(3, "pull-request.merged")])).toEqual({
    kind: "merged",
    text: "Merged",
    url: "https://github.com/acme/quatilo/pull/7",
  });
  expect(
    mergeState([
      started(1, first),
      event(2, "execution-run.finished", {
        executionRun: first,
        merged: ["quatilo"],
      }),
    ]).text,
  ).toBe("Merged");
  expect(mergeState(rerun.slice(0, 2)).text).toBe("Not merged");
  expect(mergeState([]).text).toBe("Unknown");
  expect(
    mergeState([
      started(1, first),
      event(2, "execution-run.stopped", {
        executionRun: first,
        kind: "merge-unknown",
      }),
    ]).text,
  ).toBe("Unknown");
  expect(
    mergeState([
      started(1, first),
      pr(2, "pull-request.merged"),
      event(3, "execution-run.stopped", {
        executionRun: first,
        kind: "partial-merge",
        merged: ["api"],
      }),
      event(4, "execution-run.resolved", { executionRun: first }),
    ]).text,
  ).toBe("Unknown");
  expect(
    mergeState([
      started(1, first),
      event(2, "execution-run.finished", { executionRun: first, merged: [] }),
    ]).text,
  ).toBe("Unknown");
});

test("a rerun is confirmed only once a new run starts after the request", () => {
  const request = { run: first, since: "2" };
  expect(rerunStatus(rerun.slice(0, 2), request)).toEqual({
    kind: "waiting",
    text: "Waiting for the new run to start",
  });
  expect(rerunStatus(rerun.slice(0, 3), request).kind).toBe("waiting");
  expect(rerunStatus(rerun, request)).toEqual({
    kind: "started",
    text: "Run again requested",
  });
  expect(rerunStatus(rerun, { run: first, since: "3" }).kind).toBe("waiting");
});

test("a restart is pending between its request and the next start", () => {
  expect(restartPending(rerun.slice(0, 2))).toBe(false);
  expect(restartPending(rerun.slice(0, 3))).toBe(true);
  expect(restartPending(rerun)).toBe(false);
});

test("the rerun form: cancelling sends nothing; confirming sends once with the note", () => {
  const open = rerunOpened(rerunClosed);
  expect(rerunConfirmed(rerunClosed, first).send).toBeNull();
  const cancelled = rerunCancelled({ ...open, note: "why" });
  expect(cancelled.open).toBe(false);
  expect(rerunConfirmed(cancelled, first).send).toBeNull();
  const sent = rerunConfirmed({ ...open, note: "use the new plan" }, first);
  expect(sent.send).toEqual({ run: first, note: "use the new plan" });
  expect(rerunConfirmed(sent.form, first).send).toBeNull();
  expect(rerunConfirmed({ ...open, note: "  " }, first).send).toEqual({
    run: first,
    note: null,
  });
});

test("the rerun form: a refusal shows the error and never confirms; an acceptance waits for the new run", () => {
  const request = { run: first, since: "2" };
  const sending = rerunConfirmed(
    { ...rerunOpened(rerunClosed), note: "n" },
    first,
  ).form;
  const refused = rerunAnswered(
    sending,
    "The run holds the artifact.",
    request,
  );
  expect([refused.open, refused.sending, refused.error, refused.asked]).toEqual(
    [true, false, "The run holds the artifact.", null],
  );
  expect(refused.note).toBe("n");
  const accepted = rerunAnswered(sending, null, request);
  expect([accepted.open, accepted.asked]).toEqual([false, request]);
  expect(rerunStatus(rerun.slice(0, 3), request).text).toBe(
    "Waiting for the new run to start",
  );
});

test("a pull request closed after a reopening is not merged, and links to it (specs/110-reopen-step)", () => {
  const ready = event(2, "run.pull-request-ready", {
    executionRun: first,
    service: "api",
    number: 12,
    url: "https://github.com/acme/api/pull/12",
  });
  const closedPull = event(3, "pull-request.closed", {
    executionRun: first,
    service: "api",
    repository: "acme/api",
    number: 12,
    url: "https://github.com/acme/api/pull/12",
    branchDeleted: true,
  });
  expect(mergeState([started(1, first), ready, closedPull])).toEqual({
    kind: "not-merged",
    text: "Closed after a reopening",
    url: "https://github.com/acme/api/pull/12",
  });
  const reopened = event(4, "pull-request.branch-updated", {
    executionRun: first,
    service: "api",
    number: 13,
    url: "https://github.com/acme/api/pull/13",
  });
  expect(mergeState([started(1, first), ready, closedPull, reopened])).toEqual({
    kind: "waiting",
    text: "Waiting for approval on GitHub",
    url: "https://github.com/acme/api/pull/13",
  });
});

test("a finished run's pull request is open until the Orchestrator sees it merged or closed outside Quatilo (specs/112-merged-outside)", () => {
  const ready = event(2, "run.pull-request-ready", {
    executionRun: first,
    service: "api",
    number: 12,
    url: "https://github.com/acme/api/pull/12",
  });
  const finished = event(3, "execution-run.finished", {
    executionRun: first,
    merged: [],
  });
  const ended = (position: number, type: string, extra = {}) =>
    event(position, type, {
      executionRun: first,
      service: "api",
      repository: "acme/api",
      number: 12,
      url: "https://github.com/acme/api/pull/12",
      ...extra,
    });
  const open = [started(1, first), ready, finished];
  expect(mergeState(open)).toEqual({
    kind: "waiting",
    text: "Open",
    url: "https://github.com/acme/api/pull/12",
  });
  expect(
    mergeState([
      ...open,
      ended(4, "pull-request.merged", {
        commit: "c0ffee",
        outside: { by: "rosa", at: null },
      }),
    ]),
  ).toEqual({
    kind: "merged",
    text: "Merged",
    url: "https://github.com/acme/api/pull/12",
  });
  expect(
    mergeState([
      ...open,
      ended(4, "pull-request.closed-outside", { by: null, at: null }),
    ]),
  ).toEqual({
    kind: "not-merged",
    text: "Closed",
    url: "https://github.com/acme/api/pull/12",
  });
  expect(mergeState([started(1, first), finished]).text).toBe("Unknown");
});

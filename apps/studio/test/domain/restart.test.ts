// The pure rules of running an execution again (specs/036-rerun-execution).
import { describe, expect, test } from "bun:test";
import { projectArtifactEvent } from "../../src/domain/artifact-events.ts";
import { isRefusal } from "../../src/domain/errors.ts";
import {
  decideRestart,
  type ExecutionRunSeen,
  executionRunsOf,
  restartOption,
  restartRolesOf,
} from "../../src/domain/restart.ts";

const execution = { id: "implement", name: "Implement", version: 2 };

const event = (
  position: number,
  type: string,
  executionRun: string,
  extra: Record<string, unknown> = {},
) => ({
  position: String(position),
  type,
  time: `2026-12-10T10:0${position}:00Z`,
  artifact: "a",
  executionRun,
  ...extra,
});

const run = (
  state: ExecutionRunSeen["state"],
  id = "r-1",
): ExecutionRunSeen => ({
  id,
  execution,
  state,
  kind: null,
  startedAt: "t",
  endedAt: null,
});

describe("executionRunsOf", () => {
  test("a request stays pending until its rejection or acknowledgement", () => {
    const events = [
      event(1, "execution-run.started", "r-1", { execution }),
      event(2, "execution-run.stopped", "r-1", { kind: "merge-unknown" }),
      event(3, "execution-run.resolution-requested", "r-1", {
        factId: "request",
      }),
    ];
    expect(executionRunsOf(events)[0]?.resolutionPending).toBe(true);
    expect(
      executionRunsOf([
        ...events,
        event(4, "execution-run.resolution-rejected", "r-1", {
          request: "other",
        }),
      ])[0]?.resolutionPending,
    ).toBe(true);
    expect(
      executionRunsOf([
        ...events,
        event(4, "execution-run.resolution-rejected", "r-1", {
          request: "request",
        }),
      ])[0]?.resolutionPending,
    ).toBeUndefined();
  });
  test("reads each run's execution and end, ignoring requests and step events", () => {
    expect(
      executionRunsOf([
        event(1, "execution-run.started", "r-1", { execution }),
        event(2, "execution-step.started", "r-1"),
        event(3, "execution-run.cancelled", "r-1", { kind: "needs" }),
        event(4, "execution-run.restart-requested", "r-1"),
        event(5, "execution-run.started", "r-2", { execution }),
        event(6, "execution-run.finished", "r-9"),
      ]),
    ).toEqual([
      {
        id: "r-1",
        execution,
        state: "cancelled",
        kind: "needs",
        startedAt: "2026-12-10T10:01:00Z",
        endedAt: "2026-12-10T10:03:00Z",
      },
      {
        id: "r-2",
        execution,
        state: "going",
        kind: null,
        startedAt: "2026-12-10T10:05:00Z",
        endedAt: null,
      },
    ]);
  });
});

test("restartRolesOf keeps each execution that names restart roles; others are left out", () => {
  const roles = restartRolesOf([
    {
      file: "a.yaml",
      content: { parsed: { id: "implement", restart: { roles: ["eng"] } } },
    },
    { file: "b.yaml", content: { parsed: { id: "other" } } },
    { file: "c.yaml", content: { unreadable: "broken" } },
  ]);
  expect([...roles]).toEqual([["implement", ["eng"]]]);
});

describe("restartOption", () => {
  test("finished and cancelled runs are offered to a holder of a named role", () => {
    for (const state of ["finished", "cancelled"] as const)
      expect(
        restartOption(run(state), [run(state)], "caio", ["eng"], ["eng"]),
      ).toEqual({ canRestart: true });
  });
  test("going, stopped, a holding run, a missing role or execution are not", () => {
    const code = (o: ReturnType<typeof restartOption>) =>
      o.canRestart ? null : o.reason.code;
    expect(
      code(restartOption(run("going"), [run("going")], "c", ["eng"], ["eng"])),
    ).toBe("execution-run-going");
    expect(
      code(
        restartOption(run("stopped"), [run("stopped")], "c", ["eng"], ["eng"]),
      ),
    ).toBe("execution-run-going");
    expect(
      code(
        restartOption(
          run("finished"),
          [run("finished"), run("going", "r-2")],
          "c",
          ["eng"],
          ["eng"],
        ),
      ),
    ).toBe("execution-run-going");
    expect(
      code(restartOption(run("failed" as never), [], "c", ["pm"], ["eng"])),
    ).toBe("role-required");
    expect(
      code(restartOption(run("finished"), [], "c", ["eng"], undefined)),
    ).toBe("role-required");
  });
});

describe("decideRestart", () => {
  const input = {
    artifact: "a",
    run: run("cancelled"),
    all: [run("cancelled")],
    person: "caio",
    roles: ["eng"],
    restartRoles: ["eng"],
    mode: "from-scratch" as const,
    note: "  a note  ",
  };
  const ctx = { now: "2026-12-10T12:00:00Z", id: "f-1" };
  test("records the person's request with the trimmed note", () => {
    expect(decideRestart(input, ctx)).toEqual({
      id: "f-1",
      type: "execution-run.restart-requested",
      version: 1,
      time: ctx.now,
      producer: "studio",
      actor: { kind: "person", id: "caio" },
      artifact: "a",
      payload: {
        executionRun: "r-1",
        execution: "implement",
        mode: "from-scratch",
        note: "a note",
        roles: ["eng"],
      },
    });
  });
  test("refuses an unknown run, continue, a missing role and a run going", () => {
    const codeOf = (patch: Partial<typeof input>) => {
      const d = decideRestart({ ...input, ...patch }, ctx);
      return isRefusal(d) ? d.code : null;
    };
    expect(codeOf({ run: undefined })).toBe("not-found");
    expect(codeOf({ mode: "continue" as never })).toBe(
      "restart-mode-unavailable",
    );
    expect(codeOf({ roles: ["pm"] })).toBe("role-required");
    expect(codeOf({ run: run("going"), all: [run("going")] })).toBe(
      "execution-run-going",
    );
  });
});

test("the request is projected with the person and mode, never the note or roles", () => {
  expect(
    projectArtifactEvent({
      order: 7,
      type: "execution-run.restart-requested",
      time: "t",
      artifact: "a",
      actor: { kind: "person", id: "caio" },
      payload: {
        executionRun: "r-1",
        execution: "implement",
        mode: "from-scratch",
        note: "private",
        roles: ["private"],
      },
    }),
  ).toEqual({
    position: "7",
    type: "execution-run.restart-requested",
    time: "t",
    artifact: "a",
    person: "caio",
    executionRun: "r-1",
    execution: "implement",
    mode: "from-scratch",
  });
});

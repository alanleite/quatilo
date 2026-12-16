// What the artifact's facts say of its executions, for a reopening
// (specs/110-reopen-step), and how activity shows a reopening.
import { describe, expect, test } from "bun:test";
import { projectArtifactEvent } from "../../src/domain/artifact-events.ts";
import { executionHold } from "../../src/domain/reopen.ts";

const fact = (type: string, executionRun = "e1") => ({
  type,
  payload: { executionRun },
});

describe("the execution hold", () => {
  test("nothing holds an artifact without executions", () => {
    expect(executionHold([], [])).toEqual({ frozen: false, going: null });
  });

  test("a started run holds until it finishes, is cancelled or is resolved", () => {
    expect(executionHold([fact("execution-run.started")], []).going).toContain(
      "is running",
    );
    for (const end of [
      "execution-run.finished",
      "execution-run.cancelled",
      "execution-run.resolved",
    ])
      expect(
        executionHold([fact("execution-run.started"), fact(end)], []),
      ).toEqual({ frozen: false, going: null });
  });

  test("a stopped run holds until a person resolves it", () => {
    expect(
      executionHold(
        [fact("execution-run.started"), fact("execution-run.stopped")],
        [],
      ).going,
    ).toContain("stopped for a person");
  });

  test("only the run not yet ended holds, when an earlier one ended", () => {
    expect(
      executionHold(
        [
          fact("execution-run.started", "e1"),
          fact("execution-run.cancelled", "e1"),
          fact("execution-run.started", "e2"),
        ],
        [],
      ).going,
    ).toContain("e2");
  });

  test("an unread fact that may start or restart a run holds", () => {
    for (const type of [
      "flow-run.finished",
      "execution-run.restart-requested",
      "execution-run.resolution-requested",
    ])
      expect(executionHold([], [{ type }]).going).toContain("has not yet read");
    expect(executionHold([], [{ type: "version.approved" }]).going).toBeNull();
  });

  test("a merged pull request freezes the artifact", () => {
    expect(
      executionHold(
        [
          fact("execution-run.started"),
          fact("pull-request.merged"),
          fact("execution-run.finished"),
        ],
        [],
      ),
    ).toEqual({ frozen: true, going: null });
  });
});

describe("a reopening in activity", () => {
  const base = {
    order: 7,
    time: "2026-12-16T10:00:00Z",
    artifact: "a1",
    flowRun: "r1",
  };

  test("step.reopened names the person and the new run, never the reason", () => {
    expect(
      projectArtifactEvent({
        ...base,
        type: "step.reopened",
        actor: { kind: "person", id: "bea" },
        payload: {
          step: "plan",
          number: 2,
          reason: "secret",
          roles: ["engineering"],
          newFlowRun: "r2",
        },
      }),
    ).toEqual({
      position: "7",
      type: "step.reopened",
      time: base.time,
      artifact: "a1",
      flowRun: "r1",
      person: "bea",
      step: "plan",
      number: 2,
      newFlowRun: "r2",
    });
  });

  test("version.approval-lost names who approved, and pull-request.closed the pull request", () => {
    expect(
      projectArtifactEvent({
        ...base,
        type: "version.approval-lost",
        actor: { kind: "component", id: "studio" },
        payload: {
          step: "plan",
          number: 2,
          reopenedStep: "spec",
          approvals: [{ person: "ana", roles: ["engineering"] }],
        },
      }),
    ).toMatchObject({
      flowRun: "r1",
      step: "plan",
      number: 2,
      reopenedStep: "spec",
      approvals: [{ person: "ana", roles: ["engineering"] }],
    });
    const closed = projectArtifactEvent({
      ...base,
      type: "pull-request.closed",
      actor: { kind: "component", id: "orchestrator" },
      payload: {
        executionRun: "e1",
        service: "api",
        repository: "https://github.com/example/api.git",
        number: 12,
        url: "https://github.com/example/api/pull/12",
        branchDeleted: true,
      },
    });
    expect(closed).toMatchObject({
      executionRun: "e1",
      number: 12,
      branchDeleted: true,
    });
    expect(closed).not.toHaveProperty("flowRun");
  });
});

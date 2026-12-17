import { describe, expect, test } from "bun:test";
import { route } from "../../src/domain/api.ts";
import { projectArtifactEvent } from "../../src/domain/artifact-events.ts";

const base = {
  order: 1,
  time: "2026-12-08T10:00:00Z",
  artifact: "artifact",
  flowRun: "flow-run",
  actor: { kind: "person", id: "ana" },
};

describe("artifact event projection", () => {
  test("rollout wait activity exposes only its public reason and run", () => {
    const pending = {
      kind: "external-merge",
      reason: "A pull request merged without prior evidence.",
    };
    expect(
      projectArtifactEvent({
        ...base,
        type: "execution-rollout.wait-changed",
        payload: { executionRun: "run", pending, rolloutHash: "secret" },
      }),
    ).toEqual({
      type: "execution-rollout.wait-changed",
      position: "1",
      time: base.time,
      artifact: base.artifact,
      executionRun: "run",
      pending,
    });
    expect(
      projectArtifactEvent({
        ...base,
        type: "launch.admission-requested",
        payload: { executionRun: "run", approved: { rolloutHash: "secret" } },
      }),
    ).toBeNull();
  });

  test("projects library activity without content hashes", () => {
    const event = projectArtifactEvent({
      ...base,
      type: "artifact.file-changed",
      payload: {
        file: "file-id",
        name: "reference.txt",
        action: "attached",
        hash: "sha256:private",
      },
    });
    expect(event).toMatchObject({
      person: "ana",
      file: "file-id",
      name: "reference.txt",
      action: "attached",
    });
    expect(JSON.stringify(event)).not.toContain("sha256:");
  });

  test("projects generated library activity without attributing it to a person", () => {
    const event = projectArtifactEvent({
      ...base,
      type: "artifact-file.added",
      actor: { kind: "component", id: "studio" },
      payload: {
        file: "file-id",
        name: "report.pdf",
        step: "plan",
        round: "round-id",
        hash: "sha256:private",
      },
    });
    expect(event).toEqual({
      position: "1",
      time: base.time,
      type: "artifact-file.added",
      artifact: "artifact",
      flowRun: "flow-run",
      file: "file-id",
      name: "report.pdf",
      step: "plan",
      round: "round-id",
    });
  });

  test("projects a person reaction without snapshot, roles or content", () => {
    expect(
      projectArtifactEvent({
        ...base,
        type: "version.approved",
        payload: {
          step: "plan",
          number: 2,
          roles: ["owner"],
          counts: true,
          snapshot: { input: "private" },
        },
      }),
    ).toEqual({
      position: "1",
      time: base.time,
      type: "version.approved",
      artifact: "artifact",
      flowRun: "flow-run",
      person: "ana",
      step: "plan",
      number: 2,
    });
  });

  test("does not publish unapproved types or records without an artifact", () => {
    expect(
      projectArtifactEvent({ ...base, type: "run.validated", payload: {} }),
    ).toBeNull();
    expect(
      projectArtifactEvent({
        ...base,
        artifact: undefined,
        type: "step.finished",
        payload: {},
      }),
    ).toBeNull();
  });

  test("projects failure category without its free-text reason", () => {
    expect(
      projectArtifactEvent({
        ...base,
        type: "execution-run.cancelled",
        actor: { kind: "component", id: "orchestrator" },
        payload: {
          executionRun: "run",
          kind: "failed",
          reason: "secret/file",
          need: null,
        },
      }),
    ).toEqual({
      position: "1",
      time: base.time,
      type: "execution-run.cancelled",
      artifact: "artifact",
      executionRun: "run",
      kind: "failed",
      need: null,
    });
  });

  test("permits exactly the selected Studio and Orchestrator types without internal fields", () => {
    const allowed = [
      "flow-run.started",
      "flow-run.finished",
      "version.recorded",
      "version.approved",
      "version.revision-requested",
      "round.failed",
      "step.finished",
      "execution-run.started",
      "execution-run.cancelled",
      "execution-run.stopped",
      "execution-run.finished",
      "execution-step.started",
      "execution-step.ended",
      "execution-step.sent-back",
      "pull-request.branch-updated",
      "pull-request.merged",
    ];
    for (const type of allowed) {
      const output = projectArtifactEvent({
        ...base,
        type,
        payload: {
          executionRun: "run",
          flow: { id: "f", name: "Flow", version: 1, secret: "private" },
          execution: {
            id: "e",
            name: "Execution",
            version: 1,
            secret: "private",
          },
          files: [{ path: "private", hash: "sha256:secret" }],
          snapshot: "private",
          reason: "private",
          problems: ["private"],
          branch: "private",
          step: "test",
          number: 1,
          start: 1,
          outcome: "failed",
          need: null,
          from: "test",
          to: "fix",
          returns: 1,
          max: 3,
          service: "api",
          repository: "org/api",
          url: "https://example.com",
          commit: "commit",
          kind: "failed",
          merged: ["api"],
        },
      });
      expect(output).not.toBeNull();
      expect(JSON.stringify(output)).not.toContain("sha256:secret");
      expect(JSON.stringify(output)).not.toContain('"secret"');
      expect(JSON.stringify(output)).not.toContain('"snapshot"');
      expect(JSON.stringify(output)).not.toContain('"branch"');
      if (type === "execution-run.stopped")
        expect(output?.reason).toBe("private");
      expect(JSON.stringify(output)).not.toContain("sha256:");
    }
    expect(
      projectArtifactEvent({ ...base, type: "constructor", payload: {} }),
    ).toBeNull();
    expect(
      projectArtifactEvent({
        ...base,
        order: 0,
        type: "step.finished",
        payload: {},
      }),
    ).toBeNull();
  });

  test("projects each execution fact with exactly its selected fields", () => {
    const shared = {
      executionRun: "run",
      execution: { id: "build", name: "Build", version: 2, ignored: true },
      step: "test",
      start: 2,
      outcome: "failed",
      need: "decision",
      from: "test",
      to: "build",
      returns: 1,
      max: 3,
      service: "api",
      repository: "org/api",
      number: 42,
      url: "https://example.org/42",
      commit: "abcdef",
      outside: { by: "rosa", at: "2026-12-17T10:00:00Z" },
      by: "tomas",
      at: "2026-12-17T11:00:00Z",
      kind: "failed",
      merged: ["api"],
      reason: "internal",
    };
    const cases: readonly [string, Record<string, unknown>][] = [
      [
        "execution-run.started",
        {
          executionRun: "run",
          execution: { id: "build", name: "Build", version: 2 },
        },
      ],
      [
        "execution-step.started",
        { executionRun: "run", step: "test", start: 2 },
      ],
      [
        "execution-step.ended",
        {
          executionRun: "run",
          step: "test",
          start: 2,
          outcome: "failed",
          need: "decision",
        },
      ],
      [
        "execution-step.sent-back",
        { executionRun: "run", from: "test", to: "build", returns: 1, max: 3 },
      ],
      [
        "pull-request.branch-updated",
        {
          executionRun: "run",
          service: "api",
          repository: "org/api",
          number: 42,
          url: "https://example.org/42",
        },
      ],
      [
        "pull-request.merged",
        {
          executionRun: "run",
          service: "api",
          repository: "org/api",
          number: 42,
          url: "https://example.org/42",
          commit: "abcdef",
          outside: { by: "rosa", at: "2026-12-17T10:00:00Z" },
        },
      ],
      [
        "pull-request.closed-outside",
        {
          executionRun: "run",
          service: "api",
          repository: "org/api",
          number: 42,
          url: "https://example.org/42",
          by: "tomas",
          at: "2026-12-17T11:00:00Z",
        },
      ],
      [
        "execution-run.cancelled",
        { executionRun: "run", kind: "failed", need: "decision" },
      ],
      [
        "execution-run.stopped",
        {
          executionRun: "run",
          kind: "failed",
          reason: "internal",
          merged: ["api"],
        },
      ],
      ["execution-run.finished", { executionRun: "run", merged: ["api"] }],
    ];
    for (const [type, fields] of cases)
      expect(projectArtifactEvent({ ...base, type, payload: shared })).toEqual({
        position: "1",
        time: base.time,
        type,
        artifact: "artifact",
        ...fields,
      });
  });
});

test("event stream cursor accepts zero and rejects invalid and oversized positions", () => {
  const path = "/artifacts/00000000-0000-4000-8000-000000000001/events/stream";
  expect(
    route({ method: "GET", path, body: undefined, after: "0" }),
  ).toMatchObject({
    op: "artifact-events-stream",
    after: "0",
  });
  for (const after of ["-1", "01", "", "9007199254740992", "9".repeat(100)]) {
    expect(
      route({ method: "GET", path, body: undefined, after }),
    ).toMatchObject({
      kind: "refusal",
      code: "invalid-request",
    });
  }
});

/**
 * Valid events as plain objects. Each call returns a new object, so a test can
 * change or delete one field at a time.
 */

export type RawEvent = Record<string, unknown>;

export const ids = {
  versionApproved: "0193a1f0-0000-7000-8000-000000000001",
  sessionRun: "0193a1f0-0000-7000-8000-000000000002",
  sample: "0193a1f0-0000-7000-8000-000000000003",
} as const;

export function versionApprovedWritten(): RawEvent {
  return {
    id: ids.versionApproved,
    type: "version.approved",
    version: 1,
    time: "2026-12-03T12:00:00Z",
    producer: "studio",
    actor: { kind: "person", id: "person-ana" },
    artifact: "plan-42",
    artifactVersion: "flow-run-7/plan/3",
    flowRun: "flow-run-7",
    payload: {
      step: "plan",
      number: 3,
      roles: ["engineering"],
      counts: true,
      snapshot: {},
    },
  };
}

export function versionApprovedRead(): RawEvent {
  return { order: 10, ...versionApprovedWritten() };
}

export function sessionRunWritten(): RawEvent {
  return {
    id: ids.sessionRun,
    type: "session.run",
    version: 1,
    time: "2026-12-03T12:00:05-03:00",
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    artifact: "plan-42",
    artifactVersion: "flow-run-7/plan/3",
    flowRun: "flow-run-7",
    causedBy: ids.versionApproved,
    payload: {
      session: {
        instructions: "Implement the approved plan.",
        skill: "write-spec",
        model: "opencode-go/model-a",
        contextLimit: 200000,
        timeoutSeconds: 1800,
      },
      versions: [],
      input: null,
    },
  };
}

export function sessionRunRead(): RawEvent {
  return { order: 11, ...sessionRunWritten() };
}

/** A copy of `event` without `key`. */
export function without(event: RawEvent, key: string): RawEvent {
  const copy = { ...event };
  delete copy[key];
  return copy;
}

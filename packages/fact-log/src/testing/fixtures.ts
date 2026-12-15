// Written-form facts with a fresh id each, so a test can write many of them
// and change one field at a time.

export type RawEvent = Record<string, unknown>;

export function versionApproved(overrides: RawEvent = {}): RawEvent {
  return {
    id: crypto.randomUUID(),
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
    ...overrides,
  };
}

export function sessionRun(overrides: RawEvent = {}): RawEvent {
  return {
    id: crypto.randomUUID(),
    type: "session.run",
    version: 1,
    time: "2026-12-03T12:00:05-03:00",
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    flowRun: "flow-run-7",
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
    ...overrides,
  };
}

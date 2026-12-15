// A valid `session.run` work item in the written form, for tests.
export type RawEvent = Record<string, unknown>;

export function sessionRunItem(overrides: RawEvent = {}): RawEvent {
  return {
    id: crypto.randomUUID(),
    type: "session.run",
    version: 1,
    time: "2026-12-07T12:00:00Z",
    producer: "studio",
    actor: { kind: "person", id: "person-ana" },
    flowRun: "flow-run-7",
    payload: {
      session: {
        instructions: "Write the first version of the spec.",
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

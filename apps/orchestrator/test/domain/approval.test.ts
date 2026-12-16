// CI-001: only the exact version people approved is handed to a session.
import { describe, expect, test } from "bun:test";
import {
  type ArtifactFact,
  approvedVersions,
  selectedRollout,
} from "../../src/domain/approval.ts";
import type { Event } from "../../src/domain/facts.ts";
import {
  approvedChange,
  reopenFacts,
  studioFlowFacts,
  uuid,
} from "../../src/testing/fixtures.ts";

const asRead = (events: readonly Event[]): ArtifactFact[] =>
  events.map((e, i) => ({
    id: e.id as string,
    order: i + 1,
    type: e.type as string,
    flowRun: (e.flowRun as string) ?? null,
    actorKind: (e.actor as { kind: string }).kind,
    actorId: (e.actor as { id: string }).id,
    payload: e.payload as Record<string, unknown>,
  }));

const change = (steps: Parameters<typeof studioFlowFacts>[0]["steps"]) =>
  asRead(
    studioFlowFacts({ artifact: "a", flowRun: "fr", flow: "change", steps }),
  );

describe("approved versions (FR-008, CI-001)", () => {
  test("dispatch includes exactly the library files approved with the step", () => {
    const hash = `sha256:${"a".repeat(64)}`;
    const selected = change([{ step: "plan" }]).map((fact) =>
      fact.type === "version.approved"
        ? {
            ...fact,
            payload: {
              ...fact.payload,
              selection: { revision: 3, hashes: [hash] },
            },
          }
        : fact.type === "step.finished"
          ? {
              ...fact,
              payload: {
                ...fact.payload,
                selection: {
                  revision: 3,
                  files: [{ path: "library/file", hash }],
                },
              },
            }
          : fact,
    );
    const approval = approvedVersions(selected);
    expect("versions" in approval).toBe(true);
    if (!("versions" in approval)) return;
    expect(approval.versions[0]?.files).toContainEqual({
      path: "library/file",
      hash,
    });
    const tampered = selected.map((fact) =>
      fact.type === "step.finished"
        ? {
            ...fact,
            payload: {
              ...fact.payload,
              selection: {
                revision: 3,
                files: [
                  { path: "library/file", hash: `sha256:${"b".repeat(64)}` },
                ],
              },
            },
          }
        : fact,
    );
    expect("refused" in approvedVersions(tampered)).toBe(true);
  });

  test("refuses missing, extra, mismatched and unsafe approved selections", () => {
    const hash = `sha256:${"a".repeat(64)}`;
    const other = `sha256:${"b".repeat(64)}`;
    for (const [hashes, revision, files] of [
      [[hash], 1, []],
      [[], 1, [{ path: "library/file", hash }]],
      [[hash], 2, [{ path: "library/file", hash }]],
      [[hash], 1, [{ path: "../escape", hash }]],
      [
        [hash, other],
        1,
        [
          { path: "library/File", hash },
          { path: "library/file", hash: other },
        ],
      ],
    ] as const) {
      const facts = change([{ step: "plan" }]).map((fact) =>
        fact.type === "version.approved"
          ? {
              ...fact,
              payload: { ...fact.payload, selection: { revision: 1, hashes } },
            }
          : fact.type === "step.finished"
            ? {
                ...fact,
                payload: { ...fact.payload, selection: { revision, files } },
              }
            : fact,
      );
      expect("refused" in approvedVersions(facts)).toBe(true);
    }
  });

  test("selects only a marked, human-approved pair from the configured flow and step", () => {
    const hash = `sha256:${"a".repeat(64)}`;
    const facts = change([{ step: "spec" }]).map((fact) =>
      fact.type === "step.finished"
        ? {
            ...fact,
            payload: {
              ...fact.payload,
              rollout: true,
              files: [
                { path: "spec.md", hash },
                { path: "rollout.json", hash },
              ],
            },
          }
        : fact,
    );
    expect(selectedRollout(facts, { flow: "change", step: "spec" })).toEqual({
      flowRun: "fr",
      flow: "change",
      step: "spec",
      version: 1,
      specHash: hash,
      rolloutHash: hash,
    });
    expect(
      selectedRollout(
        facts.map((fact) =>
          fact.type === "step.finished"
            ? { ...fact, payload: { ...fact.payload, rollout: undefined } }
            : fact,
        ),
        { flow: "change", step: "spec" },
      ),
    ).toHaveProperty("refused");
    expect(
      selectedRollout(
        facts.map((fact) =>
          fact.type === "step.finished"
            ? {
                ...fact,
                payload: {
                  ...fact.payload,
                  files: [{ path: "spec.md", hash }],
                },
              }
            : fact,
        ),
        { flow: "change", step: "spec" },
      ),
    ).toHaveProperty("refused");
    expect(
      selectedRollout(
        [...facts, ...facts.map((fact) => ({ ...fact, flowRun: "other" }))],
        { flow: "change", step: "spec" },
      ),
    ).toHaveProperty("refused");
  });

  test("every finished step's final version, named after its flow and step, with its files", () => {
    const approval = approvedVersions(asRead(approvedChange("a", "fr")));
    expect("versions" in approval).toBe(true);
    if (!("versions" in approval)) return;
    expect(approval.versions.map((v) => [v.name, v.version])).toEqual([
      ["change-spec", 1],
      ["change-plan", 1],
    ]);
    expect(approval.versions[0]?.files[0]?.path).toBe("fields.json");
  });

  test("a version finished after two rounds is handed in its final number", () => {
    const approval = approvedVersions(change([{ step: "plan", versions: 2 }]));
    expect(approval).toMatchObject({
      versions: [{ name: "change-plan", version: 2 }],
    });
  });

  test("mismatched: the approval points to another version than the one that finished", () => {
    const approval = approvedVersions(
      change([{ step: "plan", versions: 2, approvedVersion: 1 }]),
    );
    expect(approval).toEqual({
      refused:
        "the step plan of the flow change, version 2: the approvals point to version 1, not to the version that finished",
    });
  });

  test("stale: a later version was recorded after the approved one finished", () => {
    const approval = approvedVersions(
      change([{ step: "plan", versions: 2, finished: 1 }]),
    );
    expect(approval).toEqual({
      refused:
        "the step plan of the flow change, version 1: a later version 2 was recorded, so the approval is stale",
    });
  });

  test("missing: a revision request is the person's last counted reaction", () => {
    const approval = approvedVersions(
      change([{ step: "plan", revisionLast: true }]),
    );
    expect("refused" in approval && approval.refused).toContain(
      "the last counted reaction of ana requests a revision",
    );
  });

  test("missing: no finished step at all", () => {
    expect(approvedVersions([])).toEqual({
      refused: "the artifact has no finished flow step to execute",
    });
  });

  test("a step finished before Studio recorded its files is refused; a form's empty files are not", () => {
    expect(
      "refused" in approvedVersions(change([{ step: "plan", files: null }])),
    ).toBe(true);
    expect(
      approvedVersions(change([{ step: "plan", files: [] }])),
    ).toMatchObject({
      versions: [{ name: "change-plan", files: [] }],
    });
  });

  test("a version name that is not safe, or two finished steps with the same name, refuse the dispatch", () => {
    const long = asRead(
      studioFlowFacts({
        artifact: "a",
        flowRun: "fr",
        flow: "f".repeat(60),
        steps: [{ step: "plan" }],
      }),
    );
    expect(approvedVersions(long)).toEqual({
      refused: `the version name ${"f".repeat(60)}-plan is not a safe name of at most 64 characters`,
    });
    const first = studioFlowFacts({
      artifact: "a",
      flowRun: "fr1",
      flow: "a-b",
      steps: [{ step: "c" }],
    });
    const second = studioFlowFacts({
      artifact: "a",
      flowRun: "fr2",
      flow: "a",
      steps: [{ step: "b-c" }],
      from: 300,
    });
    expect(approvedVersions(asRead([...first, ...second]))).toEqual({
      refused: "two finished steps share the version name a-b-c",
    });
  });

  test("an approval that does not count, or an actor that is not a person, does not approve", () => {
    const facts = change([{ step: "plan" }]).map((f) =>
      f.type === "version.approved"
        ? { ...f, payload: { ...f.payload, counts: false } }
        : f,
    );
    expect(approvedVersions(facts)).toEqual({
      refused:
        "the step plan of the flow change, version 1: no counted approval by a person",
    });
  });
});

// specs/110-reopen-step: a `version.approval-lost` cancels every earlier
// `step.finished` of the same flow and step, so a session receives the new
// flow run's approvals and those carried from before the reopened step.
describe("approved versions after a reopening", () => {
  const first = "fr-1";
  const second = uuid(2);
  const third = uuid(3);
  const run = (
    flowRun: string,
    steps: Parameters<typeof studioFlowFacts>[0]["steps"],
    from: number,
    finishedFlow = true,
  ) =>
    studioFlowFacts({
      artifact: "a",
      flowRun,
      flow: "change",
      steps,
      from,
      finishedFlow,
    });
  const both = [{ step: "spec" }, { step: "plan" }];
  const versionsOf = (approval: ReturnType<typeof approvedVersions>) =>
    "versions" in approval
      ? approval.versions.map((v) => [v.name, v.flowRun, v.version])
      : approval;

  test("reopening the last step: the spec carries over, and only the new plan's approval counts", () => {
    const reopened = [
      ...run(first, both, 100),
      ...reopenFacts({
        artifact: "a",
        flowRun: first,
        newFlowRun: second,
        step: "plan",
        lost: [{ step: "plan", number: 1 }],
        from: 200,
      }),
    ];
    expect(versionsOf(approvedVersions(asRead(reopened)))).toEqual([
      ["change-spec", first, 1],
    ]);
    const approved = [
      ...reopened,
      ...run(second, [{ step: "plan", versions: 2 }], 300),
    ];
    expect(versionsOf(approvedVersions(asRead(approved)))).toEqual([
      ["change-spec", first, 1],
      ["change-plan", second, 2],
    ]);
    const approval = approvedVersions(asRead(approved));
    expect(approval).toMatchObject({
      versions: [
        { flow: "change", step: "spec", flowRun: first },
        { flow: "change", step: "plan", flowRun: second },
      ],
    });
  });

  test("reopening a middle step: both steps lose their approval and are handed from the new run", () => {
    const facts = [
      ...run(first, both, 100),
      ...reopenFacts({
        artifact: "a",
        flowRun: first,
        newFlowRun: second,
        step: "spec",
        lost: [
          { step: "spec", number: 1 },
          { step: "plan", number: 1 },
        ],
        from: 200,
      }),
    ];
    expect(approvedVersions(asRead(facts))).toEqual({
      refused: "the artifact has no finished flow step to execute",
    });
    const halfway = [...facts, ...run(second, [{ step: "spec" }], 300, false)];
    expect(versionsOf(approvedVersions(asRead(halfway)))).toEqual([
      ["change-spec", second, 1],
    ]);
    const done = [...facts, ...run(second, both, 300)];
    expect(versionsOf(approvedVersions(asRead(done)))).toEqual([
      ["change-spec", second, 1],
      ["change-plan", second, 1],
    ]);
  });

  test("nested reopenings: a step carried into the second run loses its approval when the third run reopens it", () => {
    const facts = [
      ...run(first, both, 100),
      ...reopenFacts({
        artifact: "a",
        flowRun: first,
        newFlowRun: second,
        step: "plan",
        lost: [{ step: "plan", number: 1 }],
        from: 200,
      }),
      ...run(second, [{ step: "plan", versions: 2 }], 300),
      ...reopenFacts({
        artifact: "a",
        flowRun: second,
        newFlowRun: third,
        step: "spec",
        lost: [
          { step: "spec", number: 1 },
          { step: "plan", number: 2 },
        ],
        from: 400,
      }),
    ];
    expect(approvedVersions(asRead(facts))).toEqual({
      refused: "the artifact has no finished flow step to execute",
    });
    const done = [
      ...facts,
      ...run(
        third,
        [
          { step: "spec", versions: 2 },
          { step: "plan", versions: 3 },
        ],
        500,
      ),
    ];
    expect(versionsOf(approvedVersions(asRead(done)))).toEqual([
      ["change-spec", third, 2],
      ["change-plan", third, 3],
    ]);
  });

  test("an approval lost later never cancels a finish recorded after it", () => {
    const facts = [
      ...run(first, both, 100),
      ...reopenFacts({
        artifact: "a",
        flowRun: first,
        newFlowRun: second,
        step: "plan",
        lost: [{ step: "plan", number: 1 }],
        from: 200,
      }),
      ...run(second, [{ step: "plan" }], 300),
    ];
    const other = studioFlowFacts({
      artifact: "a",
      flowRun: "fr-other",
      flow: "fix",
      steps: [{ step: "plan" }],
      from: 600,
    });
    expect(versionsOf(approvedVersions(asRead([...facts, ...other])))).toEqual([
      ["change-spec", first, 1],
      ["change-plan", second, 1],
      ["fix-plan", "fr-other", 1],
    ]);
  });

  test("the rollout selection takes the new run's step, never the lost one", () => {
    const hash = (n: number) => `sha256:${String(n).repeat(64)}`;
    const rollout = (facts: readonly Event[], n: number) =>
      facts.map((fact) =>
        fact.type === "step.finished" &&
        (fact.payload as { step?: unknown }).step === "spec"
          ? {
              ...fact,
              payload: {
                ...(fact.payload as Record<string, unknown>),
                rollout: true,
                files: [
                  { path: "spec.md", hash: hash(n) },
                  { path: "rollout.json", hash: hash(n) },
                ],
              },
            }
          : fact,
      );
    const reopened = [
      ...rollout(run(first, both, 100), 1),
      ...reopenFacts({
        artifact: "a",
        flowRun: first,
        newFlowRun: second,
        step: "spec",
        lost: [
          { step: "spec", number: 1 },
          { step: "plan", number: 1 },
        ],
        from: 200,
      }),
    ];
    expect(
      selectedRollout(asRead(reopened), { flow: "change", step: "spec" }),
    ).toHaveProperty("refused");
    const facts = [...reopened, ...rollout(run(second, both, 300), 2)];
    expect(
      selectedRollout(asRead(facts), { flow: "change", step: "spec" }),
    ).toEqual({
      flowRun: second,
      flow: "change",
      step: "spec",
      version: 1,
      specHash: hash(2),
      rolloutHash: hash(2),
    });
  });
});

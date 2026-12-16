// The reader's use case on the fakes: listeners start runs, approvals are
// checked at every dispatch, and each step's end moves the run.
import { describe, expect, test } from "bun:test";
import type { FactRead } from "../../src/app/handle-fact.ts";
import {
  approvedChange,
  implementYaml,
  studioFlowFacts,
} from "../../src/testing/fixtures.ts";
import { done, failed, orchestrator, token } from "./harness.ts";

test("a rollout execution freezes both approved files and rechecks them before dispatch", async () => {
  const o = orchestrator();
  o.workspace.content.executions["implement.yaml"] = {
    ...implementYaml,
    rollout: { flow: "change", step: "spec" },
  };
  const specHash = await o.content.put(new TextEncoder().encode("# Spec"));
  const rolloutHash = await o.content.put(
    new TextEncoder().encode(
      JSON.stringify({
        version: 1,
        area: "checkout",
        service: "api",
        environment: "production",
        flag: "checkout-v2",
        experiment: {
          name: "checkout-v2",
          variants: ["control", "treatment"],
          allocations: [50, 50],
          treatment: "treatment",
        },
        productMetric: {
          name: "purchases",
          minimumSample: 1,
          anomalyRules: [],
        },
        protectionMetrics: [
          {
            name: "errors",
            minimumSample: 1,
            anomalyRules: [],
            worseWhen: "higher",
            absoluteLimit: 1,
          },
        ],
        minimumWindowDays: 1,
        checkEveryHours: 1,
        decisionCriteria: "Compare",
        irreversibleEffects: [],
      }),
    ),
  );
  const events = approvedChange("art-rollout").map((event) =>
    event.type === "step.finished" &&
    (event.payload as { step?: string }).step === "spec"
      ? {
          ...event,
          payload: {
            ...(event.payload as Record<string, unknown>),
            rollout: true,
            files: [
              { path: "spec.md", hash: specHash },
              { path: "rollout.json", hash: rolloutHash },
            ],
          },
        }
      : event,
  );
  await o.approve("art-rollout", events);
  expect(o.work()).toHaveLength(1);
  expect(o.run().rollout).toMatchObject({ specHash, rolloutHash });
  const read = o.ports.content.read;
  o.setContent({
    read: async (hash) =>
      hash === specHash ? { kind: "mismatch" } : read(hash),
  });
  await o.endWaiting(done);
  expect(o.work()).toHaveLength(1);
  expect(o.run().ended?.kind).toBe("approval");
});

for (const [label, change, category] of [
  ["invalid payload", { payload: {} }, "invalid-payload"],
  ["unknown version", { version: 999 }, "unknown-version"],
] as const) {
  test(`a ${label} in history refuses dispatch and records no effects`, async () => {
    const o = orchestrator();
    const events = approvedChange("art-refused");
    const original = events[0];
    if (!original) throw new Error("missing fixture");
    const invalid = { ...original, ...change };
    await o.db.transaction(async (tx) => {
      tx.state.knownArtifacts.add("art-refused");
      return { commit: true, result: null };
    });
    await o.seedRaw([invalid]);
    const result = await o.handle(events.at(-1) as unknown as FactRead);
    expect(result).toMatchObject({
      kind: "fact-read-refused",
      fact: { id: original.id },
      refusal: { category },
    });
    expect(o.runs()).toEqual([]);
    expect(o.work()).toEqual([]);
    expect(o.factTypes()).toEqual([]);
  });
}
test("an archived artifact does not start an execution", async () => {
  const o = orchestrator();
  await o.db.transaction(async (tx) => {
    tx.state.archivedArtifacts.add("art-archived");
    return { commit: true, result: null };
  });
  await o.approve("art-archived");
  expect(o.runs()).toEqual([]);
  expect(o.work()).toEqual([]);
  expect(o.reports.join(" ")).toContain("archived");
});

describe("execution output files", () => {
  test("a later step and a send-back receive every earlier output without overwriting", async () => {
    const o = orchestrator();
    await o.approve("art-files");
    await o.endWaiting(done);
    const first = o.run().starts[0]?.files;
    expect(first).toHaveLength(1);
    expect(o.work()[1]?.payload.versions).toContainEqual({
      name: "execution",
      version: 1,
      files: [{ path: "implement/1/outcome.json", hash: first?.[0]?.hash }],
    });
    await o.endWaiting(failed("try again"));
    const second = o.run().starts[1]?.files;
    expect(o.work()[2]?.payload.versions).toContainEqual({
      name: "execution",
      version: 1,
      files: [
        { path: "implement/1/outcome.json", hash: first?.[0]?.hash },
        { path: "validate/2/outcome.json", hash: second?.[0]?.hash },
      ],
    });
    await o.endWaiting(done);
    expect(o.work()[3]?.payload.versions).toContainEqual({
      name: "execution",
      version: 1,
      files: [
        { path: "implement/1/outcome.json", hash: first?.[0]?.hash },
        { path: "validate/2/outcome.json", hash: second?.[0]?.hash },
        { path: "implement/3/outcome.json", hash: first?.[0]?.hash },
      ],
    });
  });

  test("a new run on the same artifact starts with no earlier files (CI-001)", async () => {
    const o = orchestrator();
    await o.approve("art-isolation");
    await o.endWaiting({
      outcome: { outcome: "needs", need: "input", reason: "x" },
    });
    expect(o.run().starts[0]?.files).toHaveLength(1);
    await o.handle(
      approvedChange("art-isolation").at(-1) as unknown as FactRead,
    );
    expect(o.runs()).toHaveLength(2);
    expect(o.work()[1]?.payload.versions).not.toContainEqual(
      expect.objectContaining({ name: "execution" }),
    );
  });

  test("a failed attempt and a duplicate fact do not contribute files", async () => {
    const o = orchestrator();
    await o.approve("art-failure");
    const item = o.run().waiting as string;
    await o.endItem(item, { notSucceeded: "timeout" });
    expect(o.run().starts[0]?.files).toEqual([]);
    await o.endItem(item, done);
    expect(o.run().starts[0]?.files).toHaveLength(1);
    await o.endItem(item, done);
    expect(o.run().starts[0]?.files).toHaveLength(1);
    expect(o.work()).toHaveLength(2);
  });
});

describe("workspace models for execution sessions", () => {
  test("the workspace image reaches the work item", async () => {
    const o = orchestrator();
    o.workspace.content.models = {
      version: 1,
      default: { model: "openrouter/vendor/default" },
      fallback: { model: "openrouter/vendor/fallback" },
      image: "company/session:local",
    };
    await o.approve("art-image");
    expect(o.work()[0]?.payload.session).toMatchObject({
      image: "company/session:local",
    });
  });
  test.each([
    [{}, "openrouter/vendor/default", "high"],
    [{ thinking: "max" }, "openrouter/vendor/default", "max"],
    [
      { model: "openrouter/vendor/other" },
      "openrouter/vendor/other",
      undefined,
    ],
    [
      { model: "openrouter/vendor/other", thinking: "low" },
      "openrouter/vendor/other",
      "low",
    ],
  ])(
    "resolves %o through the shared rule",
    async (override, model, thinking) => {
      const o = orchestrator();
      const execution = structuredClone(implementYaml);
      const session = execution.steps[0]?.session;
      if (!session) throw new Error("missing session");
      delete (session as { model?: string }).model;
      Object.assign(session, override);
      o.workspace.content.executions = { "implement.yaml": execution };
      await o.approve("art-models");
      expect(o.work()[0]?.payload.session).toMatchObject({
        model,
        fallback: { model: "openrouter/vendor/fallback", thinking: "low" },
      });
      expect(
        (o.work()[0]?.payload.session as { thinking?: string } | undefined)
          ?.thinking,
      ).toBe(thinking);
    },
  );

  test("an invalid models file stops the run without a work item", async () => {
    const o = orchestrator();
    o.workspace.content.models = null;
    await o.approve("art-invalid-models");
    expect(o.run().ended?.reason).toContain("models.yaml");
    expect(o.work()).toEqual([]);
  });

  test("an undeclared step provider stops the run before enqueue", async () => {
    const o = orchestrator();
    const execution = structuredClone(implementYaml);
    const session = execution.steps[0]?.session;
    if (!session) throw new Error("missing session");
    session.model = "missing/model";
    o.workspace.content.executions = { "implement.yaml": execution };
    await o.approve("art-unknown-provider");
    expect(o.run().ended?.reason).toContain("not declared");
    expect(o.work()).toEqual([]);
  });

  test("a changed models file is read again for the next step", async () => {
    const o = orchestrator();
    await o.approve("art-model-change");
    o.workspace.content.models = {
      version: 1,
      default: { model: "openrouter/vendor/new" },
      fallback: { model: "openrouter/vendor/new-fallback" },
    };
    await o.endWaiting(done);
    expect(o.work()[1]?.payload.session).toMatchObject({
      model: "openrouter/vendor/model-b",
      fallback: { model: "openrouter/vendor/new-fallback" },
    });
  });
});

describe("a listener starts an execution run (US1, FR-005, FR-006)", () => {
  test("the change flow finishing starts implement and enqueues its first step", async () => {
    const o = orchestrator();
    await o.approve("art-1");
    const run = o.run();
    expect(run.artifact).toBe("art-1");
    expect(run.execution.id).toBe("implement");
    expect(o.factTypes()).toEqual([
      "execution-run.started",
      "execution-step.started",
    ]);
    const work = o.work();
    expect(work).toHaveLength(1);
    expect(work[0]?.payload.versions).toMatchObject([
      { name: "change-spec", version: 1 },
      { name: "change-plan", version: 1 },
    ]);
    expect(work[0]?.payload.code).toEqual({
      branch: "quatilo/art-1",
      prepare: "continue",
      pullRequest: {
        title: "Artifact art-1",
        links: [
          "- Artifact: Artifact art-1 (art-1)",
          "- change / spec, version 1 (flow run fr-art-1)",
          "- change / plan, version 1 (flow run fr-art-1)",
        ].join("\n"),
        footer: `Quatilo execution run ${run.id}, step implement, attempt 1`,
      },
    });
  });

  test("another flow finishing, or another fact, starts nothing", async () => {
    const o = orchestrator();
    await o.approve(
      "art-2",
      studioFlowFacts({
        artifact: "art-2",
        flowRun: "fr-2",
        flow: "idea",
        steps: [{ step: "frame" }],
      }),
    );
    expect(o.runs()).toEqual([]);
    await o.handle({
      id: "x",
      type: "version.recorded",
      artifact: "art-2",
      flowRun: "fr-2",
      payload: {},
    });
    expect(o.runs()).toEqual([]);
  });

  test("the same fact read again starts nothing more", async () => {
    const o = orchestrator();
    const events = approvedChange("art-3");
    await o.approve("art-3", events);
    await o.handle(events.at(-1) as unknown as FactRead);
    expect(o.runs()).toHaveLength(1);
    expect(o.work()).toHaveLength(1);
    expect(o.reports.join("\n")).toContain("started nothing");
  });

  test("a listener naming a missing or invalid execution starts nothing and says so", async () => {
    const o = orchestrator();
    o.workspace.content.executions = { "implement.yaml": { version: 1 } };
    await o.approve("art-4");
    expect(o.runs()).toEqual([]);
    expect(o.reports.join("\n")).toContain(
      "names the execution implement, which is missing or invalid",
    );
  });

  test("a workspace with no listeners, executions or services starts nothing", async () => {
    const o = orchestrator();
    o.workspace.content.listeners = {};
    o.workspace.content.executions = {};
    o.workspace.content.services = {};
    await o.approve("art-5");
    expect(o.runs()).toEqual([]);
    expect(o.reports).toEqual([]);
  });
});

describe("setup at the run's start (FR-018, FR-019)", () => {
  const cases: [
    string,
    (o: ReturnType<typeof orchestrator>) => void,
    string,
  ][] = [
    [
      "no token in .env",
      (o) => {
        o.workspace.content.env = null;
        o.code.control.setToken(null);
      },
      "has no QUATILO_GITHUB_TOKEN",
    ],
    [
      "a dependency cycle",
      (o) => {
        o.workspace.content.services = {
          "api.yaml": {
            version: 1,
            id: "api",
            repository: "https://github.com/e/api.git",
            branch: "main",
            dependsOn: ["web"],
          },
          "web.yaml": {
            version: 1,
            id: "web",
            repository: "https://github.com/e/web.git",
            branch: "main",
            dependsOn: ["api"],
          },
        };
      },
      "form a cycle",
    ],
    [
      "a repository with no owner and name",
      (o) => {
        o.workspace.content.services = {
          "api.yaml": {
            version: 1,
            id: "api",
            repository: "api",
            branch: "main",
          },
        };
      },
      "names no owner and repository",
    ],
  ];
  for (const [name, change, reason] of cases)
    test(`${name} cancels the run before any session`, async () => {
      const o = orchestrator();
      change(o);
      await o.approve("art-setup");
      expect(o.run().state).toBe("cancelled");
      expect(o.run().ended?.kind).toBe("setup");
      expect(o.run().ended?.reason).toContain(reason);
      expect(o.work()).toEqual([]);
    });
});

describe("only approved work runs (US2, FR-008, CI-001)", () => {
  test("execution requests the exact library content recorded at approval", async () => {
    const o = orchestrator();
    const hash = `sha256:${"a".repeat(64)}`;
    const path = "library/589d7b1a-8f06-4a77-89d5-680319a094c8/reference.txt";
    const events = approvedChange("art-library").map((fact) => {
      if (fact.type === "version.approved")
        return {
          ...fact,
          payload: {
            ...(fact.payload as Record<string, unknown>),
            selection: { revision: 1, hashes: [hash] },
          },
        };
      if (fact.type === "step.finished")
        return {
          ...fact,
          payload: {
            ...(fact.payload as Record<string, unknown>),
            selection: { revision: 1, files: [{ path, hash }] },
          },
        };
      return fact;
    });
    const finished = events.at(-1);
    if (!finished) throw new Error("missing flow finish");
    const later = {
      ...finished,
      id: "00000000-0000-4000-8000-000000000999",
      type: "artifact.file-changed",
      payload: {
        file: "589d7b1a-8f06-4a77-89d5-680319a094c8",
        name: "reference.txt",
        action: "disregarded",
      },
    };
    await o.approve("art-library", [...events.slice(0, -1), later, finished]);
    expect(o.work()[0]?.payload.versions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          files: expect.arrayContaining([{ path, hash }]),
        }),
      ]),
    );
  });

  test("a stale plan cancels the run with the reason, and nothing is enqueued", async () => {
    const o = orchestrator();
    await o.approve(
      "art-6",
      studioFlowFacts({
        artifact: "art-6",
        flowRun: "fr-6",
        flow: "change",
        steps: [{ step: "spec" }, { step: "plan", versions: 2, finished: 1 }],
      }),
    );
    expect(o.run().state).toBe("cancelled");
    expect(o.run().ended?.kind).toBe("approval");
    expect(o.run().ended?.reason).toContain("stale");
    expect(o.work()).toEqual([]);
    expect(o.factTypes()).toEqual([
      "execution-run.started",
      "execution-run.cancelled",
    ]);
  });

  test("a mismatched approval cancels the run", async () => {
    const o = orchestrator();
    await o.approve(
      "art-7",
      studioFlowFacts({
        artifact: "art-7",
        flowRun: "fr-7",
        flow: "change",
        steps: [{ step: "plan", versions: 2, approvedVersion: 1 }],
      }),
    );
    expect(o.run().ended?.reason).toContain("the approvals point to version 1");
    expect(o.work()).toEqual([]);
  });

  test("approvals are checked again at every later dispatch", async () => {
    const o = orchestrator();
    await o.approve("art-8");
    const later = studioFlowFacts({
      artifact: "art-8",
      flowRun: "fr-art-8",
      flow: "change",
      steps: [{ step: "plan", versions: 2, finished: 0 }],
      from: 900,
      finishedFlow: false,
    }).filter(
      (e) =>
        e.type === "version.recorded" &&
        (e.payload as { number: number }).number === 2,
    );
    await o.seed(later);
    await o.endWaiting(done);
    expect(o.run().state).toBe("cancelled");
    expect(o.run().ended?.kind).toBe("approval");
    expect(o.work()).toHaveLength(1);
  });
});

describe("how a step ends (US3, FR-010, FR-011, CI-002)", () => {
  test("validation fails, goes back with the reason, then the run reaches its merge step", async () => {
    const o = orchestrator();
    await o.approve("art-9");
    await o.endWaiting(done);
    expect(o.work()[1]?.payload.session).toMatchObject({
      skill: "validate-change",
    });
    await o.endWaiting(failed("3 tests fail"));
    const back = o.work()[2];
    expect(back?.payload.session).toMatchObject({ skill: "implement-plan" });
    expect(back?.payload.input).toMatchObject({
      sentBack: {
        from: "validate",
        reason: "3 tests fail",
        returns: 1,
        max: 3,
      },
    });
    await o.endWaiting(done);
    await o.endWaiting(done);
    expect(o.run().merge).not.toBeNull();
    expect(o.factTypes()).toContain("execution-step.sent-back");
  });

  test("the limit exhausted cancels the run with the last failure", async () => {
    const o = orchestrator();
    await o.approve("art-10");
    for (let i = 0; i < 4; i += 1) {
      await o.endWaiting(done);
      await o.endWaiting(failed(`failure ${i}`));
    }
    expect(o.run().state).toBe("cancelled");
    expect(o.run().ended).toMatchObject({ kind: "limit" });
    expect(o.run().ended?.reason).toContain("failure 3");
  });

  test("needs cancels the run with what the session needs", async () => {
    const o = orchestrator();
    await o.approve("art-11");
    await o.endWaiting({
      outcome: {
        outcome: "needs",
        need: "decision",
        reason: "which currency?",
      },
    });
    expect(o.run().ended).toEqual({
      kind: "needs",
      reason: "which currency?",
      need: "decision",
    });
    expect(o.work()).toHaveLength(1);
  });

  test("a missing outcome file or a given-up item is a failure, never done", async () => {
    const o = orchestrator();
    await o.approve("art-12");
    await o.endWaiting({ noFile: true });
    expect(o.run().starts[0]?.files?.[0]?.path).toBe("notes.md");
    expect(o.run().ended).toMatchObject({
      kind: "failed",
      reason: "the session wrote no outcome.json",
    });
    const g = orchestrator();
    await g.approve("art-13");
    await g.endWaiting({ givenUp: "timeout" });
    expect(g.run().ended?.reason).toContain(
      "given up after its attempts (timeout)",
    );
  });

  test("a failed attempt the queue retries changes nothing; a foreign work item is ignored", async () => {
    const o = orchestrator();
    await o.approve("art-14");
    await o.endWaiting({ notSucceeded: "timeout" });
    expect(o.run().state).toBe("going");
    await o.endItem("10000000-0000-4000-8000-0000000000ee", done);
    expect(o.run().step).toBe(0);
  });

  test("no work item, fact or store row holds the code host's token (CI-005)", async () => {
    const o = orchestrator();
    await o.approve("art-15");
    await o.endWaiting(done);
    const all = JSON.stringify({
      work: o.work(),
      facts: o.orchestratorFacts(),
      runs: o.runs(),
      reports: o.reports,
    });
    expect(all).not.toContain(token);
  });
});

import { expect, test } from "bun:test";
import {
  invokeLaunchAction,
  recordLaunchFact,
  replayLaunchFacts,
} from "../src/app/launch.ts";
import { alertOperationId } from "../src/domain/alert-operation.ts";
import { fakeAlertDigest } from "../src/testing/alert-digest.fake.ts";
import { createFakeContentStore } from "../src/testing/content-store.fake.ts";
import { createFakeDatabase } from "../src/testing/fake-database.ts";
import { createFakeFacts } from "../src/testing/facts.fake.ts";
import { studioFlowFacts, uuid } from "../src/testing/fixtures.ts";
import { createFakeOrchestratorStore } from "../src/testing/orchestrator-store.fake.ts";

test("action intent is recorded once after checking the approved version", async () => {
  const db = createFakeDatabase();
  const store = createFakeOrchestratorStore(db);
  const facts = createFakeFacts(db);
  const content = createFakeContentStore();
  const event = {
    id: uuid(9000),
    type: "launch.action-requested",
    version: 1,
    time: "2026-12-12T12:00:00Z",
    producer: "orchestrator",
    actor: { kind: "component", id: "orchestrator" },
    artifact: "art-launch",
    payload: {
      launch: uuid(9001),
      policyVersion: "v1",
      key: "deploy",
      request: {
        capability: "deploy",
        operation: "deploy",
        data: {
          service: "shop",
          environment: "test",
          version: "v2",
          operationId: "op-1",
        },
      },
    },
  };
  const ports = { store, facts, content, alertDigest: fakeAlertDigest };
  const started = {
    ...event,
    id: uuid(8999),
    type: "launch.started",
    payload: {
      launch: uuid(9001),
      policyVersion: "v1",
      approvedVersion: "change-plan/1",
      policyFile: "launch.json",
      policy: {
        service: "shop",
        environment: "test",
        version: "v2",
        previousVersion: "v1",
        flag: "checkout",
        metric: "errors",
        alertId: "guardrail",
        alertMessage: "threshold breached",
        stages: [100],
        threshold: 5,
        maxAgeMs: 1000,
        windowMs: 1000,
        experiment: null,
        irreversibleEffects: [],
        responsible: "ana",
      },
    },
  };
  const hash = await content.put(
    new TextEncoder().encode(JSON.stringify(started.payload.policy)),
  );
  await db.transaction(async (tx) => {
    facts.seed(
      tx,
      studioFlowFacts({
        artifact: "art-launch",
        flowRun: "fr-launch",
        flow: "change",
        steps: [
          { step: "spec" },
          { step: "plan", files: [{ path: "launch.json", hash }] },
        ],
      }),
    );
    return { commit: true, result: null };
  });
  const refusedFacts = {
    ...facts,
    ofArtifact: async () => ({
      kind: "fact-read-refused" as const,
      fact: { order: 1 },
      refusal: { category: "invalid-payload" as const, issues: [] },
    }),
  };
  const beforeRefusal = db.committed();
  await expect(
    recordLaunchFact(
      { ...ports, facts: refusedFacts },
      started,
      "change-plan/1",
    ),
  ).rejects.toThrow("launch approval facts were refused");
  expect(db.committed()).toEqual(beforeRefusal);
  await expect(
    recordLaunchFact(
      ports,
      {
        ...started,
        id: uuid(8998),
        payload: {
          ...started.payload,
          policy: { ...started.payload.policy, version: "not-approved" },
        },
      },
      "change-plan/1",
    ),
  ).rejects.toThrow("differs from the approved file");
  expect(await recordLaunchFact(ports, started, "change-plan/1")).toBe(
    "recorded",
  );
  const beforeActionRefusal = db.committed();
  await expect(
    recordLaunchFact({ ...ports, facts: refusedFacts }, event, "change-plan/1"),
  ).rejects.toThrow("launch approval facts were refused");
  expect(db.committed()).toEqual(beforeActionRefusal);
  await expect(
    recordLaunchFact(
      {
        ...ports,
        facts: {
          ...facts,
          write: async () => {
            throw new Error("interrupted before commit");
          },
        },
      },
      event,
      "change-plan/1",
    ),
  ).rejects.toThrow("interrupted before commit");
  expect(db.committed().launches.get(uuid(9001))).toHaveLength(1);
  const lostCommitStore: typeof store = {
    ...store,
    async transaction(work) {
      await store.transaction(work);
      throw new Error("commit response lost");
    },
  };
  await expect(
    recordLaunchFact(
      { ...ports, store: lostCommitStore },
      event,
      "change-plan/1",
    ),
  ).rejects.toThrow("commit response lost");
  expect(
    (
      await Promise.all([
        recordLaunchFact(ports, event, "change-plan/1"),
        recordLaunchFact(ports, event, "change-plan/1"),
      ])
    ).toSorted(),
  ).toEqual(["existing", "existing"]);
  expect(db.committed().launches.get(uuid(9001))).toHaveLength(2);
  expect(
    db
      .committed()
      .facts.filter(({ event }) => event.type === "launch.action-requested"),
  ).toHaveLength(1);
  const concurrentLaunch = uuid(9050);
  await recordLaunchFact(
    ports,
    {
      ...started,
      id: uuid(9051),
      payload: { ...started.payload, launch: concurrentLaunch },
    },
    "change-plan/1",
  );
  const concurrentIntent = {
    ...event,
    id: uuid(9052),
    payload: { ...event.payload, launch: concurrentLaunch },
  };
  expect(
    (
      await Promise.all([
        recordLaunchFact(ports, concurrentIntent, "change-plan/1"),
        recordLaunchFact(ports, concurrentIntent, "change-plan/1"),
      ])
    ).toSorted(),
  ).toEqual(["existing", "recorded"]);
  await expect(
    recordLaunchFact(ports, { ...event, id: uuid(9002) }, "change-plan/2"),
  ).rejects.toThrow();
  expect(
    await recordLaunchFact(
      ports,
      { ...event, id: uuid(9003) },
      "change-plan/1",
    ),
  ).toBe("existing");
  await expect(
    recordLaunchFact(
      ports,
      {
        ...event,
        id: uuid(9004),
        payload: {
          ...event.payload,
          request: {
            ...event.payload.request,
            data: { ...event.payload.request.data, version: "different" },
          },
        },
      },
      "change-plan/1",
    ),
  ).rejects.toThrow("conflicting launch action");
  const message = "threshold breached";
  const alert = {
    ...event,
    id: uuid(9010),
    payload: {
      ...event.payload,
      key: "alert",
      request: {
        capability: "alerts",
        operation: "send",
        data: {
          alertId: "guardrail",
          message,
          operationId: alertOperationId(
            JSON.stringify([uuid(9001), "breach", "guardrail"]),
            fakeAlertDigest.digest(message),
          ),
        },
      },
    },
  };
  await expect(recordLaunchFact(ports, alert, "change-plan/1")).rejects.toThrow(
    "not permitted",
  );
  await expect(
    recordLaunchFact(
      ports,
      {
        ...alert,
        id: uuid(9011),
        payload: {
          ...alert.payload,
          request: {
            ...alert.payload.request,
            data: { ...alert.payload.request.data, message: "different" },
          },
        },
      },
      "change-plan/1",
    ),
  ).rejects.toThrow("does not match its message");
  const later = studioFlowFacts({
    artifact: "art-launch",
    flowRun: "fr-launch",
    flow: "change",
    steps: [{ step: "plan", versions: 2, finished: 1 }],
    from: 200,
  }).find(
    (fact) =>
      fact.type === "version.recorded" &&
      (fact.payload as { number: number }).number === 2,
  );
  if (!later) throw new Error("missing test version");
  await db.transaction(async (tx) => {
    facts.seed(tx, [later]);
    return { commit: true, result: null };
  });
  await expect(
    recordLaunchFact(ports, { ...event, id: uuid(9005) }, "change-plan/1"),
  ).rejects.toThrow("stale");
});

test.each([
  "pending intent",
  "lost observation",
  "lost outcome",
  "concurrent controllers",
] as const)(
  "a recovered %s is observed, never sent again",
  async (interruption) => {
    const db = createFakeDatabase();
    const store = createFakeOrchestratorStore(db);
    const facts = createFakeFacts(db);
    const content = createFakeContentStore();
    const launch = uuid(9100);
    const base = {
      version: 1,
      time: "2026-12-12T12:00:00Z",
      producer: "orchestrator",
      actor: { kind: "component", id: "orchestrator" },
      artifact: "art-recover",
    };
    const ports = {
      store,
      facts,
      content,
      alertDigest: fakeAlertDigest,
      clock: { now: () => "2026-12-12T12:00:00Z" },
      ids: {
        next: (() => {
          let n = 9200;
          return () => uuid(n++);
        })(),
      },
      capabilities: {
        generation: async () => "test-generation",
        invoke: async (request: { operation: string; data: unknown }) => {
          calls.push(request.operation);
          const data = request.data as Record<string, string>;
          return {
            kind: "ok" as const,
            data: data.alertId
              ? {
                  alertId: data.alertId,
                  operationId: data.operationId,
                  state: "sent",
                  observedAt: "2026-12-12T12:00:00Z",
                }
              : {
                  ...data,
                  state: "applied",
                  observedAt: "2026-12-12T12:00:00Z",
                },
          };
        },
      },
    };
    const calls: string[] = [];
    const start = {
      ...base,
      id: uuid(9101),
      type: "launch.started",
      payload: {
        launch,
        policyVersion: "v1",
        approvedVersion: "change-plan/1",
        policyFile: "launch.json",
        policy: {
          service: "shop",
          environment: "test",
          version: "v2",
          previousVersion: "v1",
          flag: "checkout",
          metric: "errors",
          alertId: "guardrail",
          alertMessage: "threshold breached",
          stages: [100],
          threshold: 5,
          maxAgeMs: 1000,
          windowMs: 1000,
          experiment: null,
          irreversibleEffects: [],
          responsible: "ana",
        },
      },
    };
    const hash = await content.put(
      new TextEncoder().encode(JSON.stringify(start.payload.policy)),
    );
    await db.transaction(async (tx) => {
      facts.seed(
        tx,
        studioFlowFacts({
          artifact: "art-recover",
          flowRun: "fr-recover",
          flow: "change",
          steps: [
            { step: "spec" },
            { step: "plan", files: [{ path: "launch.json", hash }] },
          ],
        }),
      );
      return { commit: true, result: null };
    });
    const intent = {
      ...base,
      id: uuid(9102),
      type: "launch.action-requested",
      payload: {
        launch,
        policyVersion: "v1",
        key: "deploy",
        request: {
          capability: "deploy",
          operation: "deploy",
          data: {
            service: "shop",
            environment: "test",
            version: "v2",
            operationId: "deploy-1",
          },
        },
      },
    };
    await recordLaunchFact(ports, start, "change-plan/1");
    if (interruption === "concurrent controllers") {
      await Promise.allSettled([
        invokeLaunchAction(ports, intent, "change-plan/1", 1000),
        invokeLaunchAction(ports, intent, "change-plan/1", 1000),
      ]);
      expect(calls.filter((call) => call === "deploy")).toHaveLength(1);
      const recorded = db.committed().launches.get(launch) ?? [];
      expect(
        recorded.filter((fact) => fact.type === "launch.action-requested"),
      ).toHaveLength(1);
      return;
    }
    if (interruption === "pending intent") {
      await recordLaunchFact(ports, intent, "change-plan/1");
    } else {
      await expect(
        invokeLaunchAction(
          {
            ...ports,
            facts: {
              ...facts,
              async write(tx, events) {
                if (
                  events.some(
                    (event) =>
                      event.type ===
                      (interruption === "lost observation"
                        ? "launch.observed"
                        : "launch.action-observed"),
                  )
                )
                  throw new Error("result commit interrupted");
                return facts.write(tx, events);
              },
            },
          },
          intent,
          "change-plan/1",
          1000,
        ),
      ).rejects.toThrow("result commit interrupted");
      expect(calls).toEqual(["deploy"]);
    }
    await invokeLaunchAction(ports, intent, "change-plan/1", 1000);
    const expectedCalls =
      interruption === "pending intent" ? ["observe"] : ["deploy", "observe"];
    expect(calls).toEqual(expectedCalls);
    await invokeLaunchAction(ports, intent, "change-plan/1", 1000);
    expect(calls).toEqual(expectedCalls);
    const history = db.committed().launches.get(launch) ?? [];
    expect(
      replayLaunchFacts(history, fakeAlertDigest).state.actions.deploy?.outcome,
    ).toBe("confirmed");
  },
);

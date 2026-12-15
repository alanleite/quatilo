import { expect, test } from "bun:test";
import { runLaunch } from "../src/app/launch-run.ts";
import { recordLaunchFact, replayLaunchFacts } from "../src/app/launch.ts";
import { fakeAlertDigest } from "../src/testing/alert-digest.fake.ts";
import { createFakeContentStore } from "../src/testing/content-store.fake.ts";
import { createFakeDatabase } from "../src/testing/fake-database.ts";
import { createFakeFacts } from "../src/testing/facts.fake.ts";
import { studioFlowFacts, uuid } from "../src/testing/fixtures.ts";
import { createFakeOrchestratorStore } from "../src/testing/orchestrator-store.fake.ts";

for (const [name, value, expected] of [
  ["healthy", 1, "finished"],
  ["breach", 10, "rolled-back"],
  ["breach-interrupted", 10, "rolled-back"],
  ["breach-slow-commit", 10, "rolled-back"],
  ["alert-failed", 10, "hold"],
  ["deploy-timeout", 1, "hold"],
  ["deploy-response-lost", 1, "hold"],
  ["advance-hold-race", 1, "hold"],
  ["protect-hold-race", 10, "hold"],
  ["disable-hold-race", 10, "hold"],
  ["rollback-hold-race", 10, "hold"],
  ["pre-exposure", 1, "hold"],
  ["missing", null, "hold"],
] as const) {
  test(`${name} scenario records and replays`, async () => {
    const db = createFakeDatabase();
    const facts = createFakeFacts(db);
    const store = createFakeOrchestratorStore(db);
    const content = createFakeContentStore();
    const calls: string[] = [];
    const clock = "2026-12-12T12:00:00.000Z";
    let tick = Date.parse(clock);
    let delayed = false;
    const factsPort: typeof facts = {
      ...facts,
      async write(tx, events) {
        await facts.write(tx, events);
        if (
          name === "breach-slow-commit" &&
          !delayed &&
          events.some(
            (event) =>
              event.type === "launch.observed" &&
              (event.payload as { key?: string }).key === "metric:10",
          )
        ) {
          delayed = true;
          tick += 700000;
        }
      },
    };
    let n = 20000;
    const ports = {
      store,
      facts: factsPort,
      content,
      clock: {
        now: () => {
          tick += name === "pre-exposure" ? 0 : 2000;
          return new Date(tick).toISOString();
        },
      },
      ids: { next: () => uuid(n++) },
      alertDigest: fakeAlertDigest,
      capabilities: {
        generation: async () => "test-generation",
        invoke: async (request: {
          capability: string;
          operation: string;
          data: unknown;
          now: string;
        }) => {
          calls.push(`${request.capability}:${request.operation}`);
          const data = request.data as Record<string, unknown>;
          if (
            name === "deploy-response-lost" &&
            request.capability === "deploy"
          )
            throw new Error("provider response lost after dispatch");
          if (name === "deploy-timeout" && request.capability === "deploy")
            return {
              kind: "hold" as const,
              reason: "timeout" as const,
              effectMayHaveHappened: true,
            };
          if (request.capability === "metrics")
            return value === null
              ? {
                  kind: "hold" as const,
                  reason: "unknown" as const,
                  effectMayHaveHappened: false,
                }
              : {
                  kind: "ok" as const,
                  data: {
                    ...data,
                    value,
                    source: "fake",
                    observedAt: request.now,
                  },
                };
          if (request.capability === "alerts")
            if (name === "alert-failed")
              return {
                kind: "hold" as const,
                reason: "timeout" as const,
                effectMayHaveHappened: true,
              };
          if (request.capability === "alerts")
            return {
              kind: "ok" as const,
              data: {
                alertId: data.alertId,
                operationId: data.operationId,
                state: "sent",
                observedAt: request.now,
              },
            };
          return {
            kind: "ok" as const,
            data: { ...data, state: "applied", observedAt: request.now },
          };
        },
      },
    };
    const launch = uuid(19000);
    const start = {
      id: uuid(19001),
      type: "launch.started",
      version: 1,
      time: clock,
      producer: "orchestrator",
      actor: { kind: "component", id: "orchestrator" },
      artifact: "art-scenario",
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
          alertMessage: "breach",
          stages: [10, 100],
          threshold: 5,
          maxAgeMs: 600000,
          windowMs: 1000,
          experiment: { name: "exp", variants: ["a", "b"] },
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
          artifact: "art-scenario",
          flowRun: "fr-scenario",
          flow: "change",
          steps: [
            { step: "spec" },
            { step: "plan", files: [{ path: "launch.json", hash }] },
          ],
        }),
      );
      return { commit: true, result: null };
    });
    let injected = false;
    const raceStore: typeof store = {
      ...store,
      async transaction(work) {
        const result = await store.transaction(work);
        const history = db.committed().launches.get(launch) ?? [];
        const last = history.at(-1);
        const key = (last?.payload as { key?: string } | undefined)?.key;
        if (
          !injected &&
          last?.type === "launch.action-requested" &&
          ((name === "advance-hold-race" && key === "deploy") ||
            (name === "protect-hold-race" && key === "alert") ||
            (name === "disable-hold-race" && key === "disable") ||
            (name === "rollback-hold-race" && key === "rollback"))
        ) {
          injected = true;
          await recordLaunchFact(
            ports,
            {
              ...start,
              id: ports.ids.next(),
              type: "launch.person-requested",
              payload: {
                launch,
                policyVersion: "v1",
                key: "race",
                reason: "unknown",
                responsible: "ana",
              },
            },
            "change-plan/1",
          );
          if (name === "protect-hold-race")
            await recordLaunchFact(
              ports,
              {
                ...start,
                id: ports.ids.next(),
                type: "launch.action-requested",
                payload: {
                  launch,
                  policyVersion: "v1",
                  key: "disable",
                  request: {
                    capability: "flags",
                    operation: "set",
                    data: {
                      flag: "checkout",
                      environment: "test",
                      percentage: 0,
                      operationId: `${launch}:disable`,
                    },
                  },
                },
              },
              "change-plan/1",
            );
        }
        return result;
      },
    };
    const runPorts = { ...ports, store: raceStore };
    if (name === "breach-interrupted") {
      await expect(
        runLaunch(
          {
            ...ports,
            facts: {
              ...facts,
              async write(tx, events) {
                if (
                  events.some(
                    (event) =>
                      event.type === "launch.decision-made" &&
                      (event.payload as { inputs: string[] }).inputs.length > 0,
                  )
                )
                  throw new Error("decision commit interrupted");
                return facts.write(tx, events);
              },
            },
          },
          start,
          "change-plan/1",
          { kind: "known", unresolved: [] },
        ),
      ).rejects.toThrow("decision commit interrupted");
    }
    expect(
      await runLaunch(runPorts, start, "change-plan/1", {
        kind: "known",
        unresolved: [],
      }),
    ).toBe(expected);
    const history = db.committed().launches.get(launch) ?? [];
    if (name === "breach-interrupted") {
      const metric = history.find(
        (event) =>
          event.type === "launch.observed" &&
          (event.payload as { key?: string }).key === "metric:10",
      );
      expect(
        history.some(
          (event) =>
            event.type === "launch.decision-made" &&
            (event.payload as { inputs: string[] }).inputs.includes(
              metric?.id as string,
            ),
        ),
      ).toBe(true);
    }
    const before = calls.length;
    const replay = replayLaunchFacts(history, fakeAlertDigest);
    expect(replay.decisions.length).toBeGreaterThan(0);
    expect(replay.outcome).toBe(expected);
    if (name === "healthy") {
      let stripped = false;
      const withoutInput = history.map((event) => {
        const payload = event.payload as { inputs?: string[] };
        if (
          !stripped &&
          event.type === "launch.decision-made" &&
          payload.inputs?.length
        ) {
          stripped = true;
          return { ...event, payload: { ...payload, inputs: [] } };
        }
        return event;
      });
      expect(() => replayLaunchFacts(withoutInput, fakeAlertDigest)).toThrow(
        "decision inputs do not match metric observations",
      );
      for (const field of ["service", "windowStart"] as const) {
        const tampered = history.map((event) => {
          const payload = event.payload as {
            observation?: {
              capability: string;
              result: Record<string, unknown>;
            };
          };
          if (payload.observation?.capability !== "metrics") return event;
          return {
            ...event,
            payload: {
              ...payload,
              observation: {
                ...payload.observation,
                result: { ...payload.observation.result, [field]: "wrong" },
              },
            },
          };
        });
        expect(() => replayLaunchFacts(tampered, fakeAlertDigest)).toThrow();
      }
    }
    expect(calls).toHaveLength(before);
    expect(calls).toContain("experiments:configure");
    if (name === "advance-hold-race") {
      expect(injected).toBe(true);
      expect(calls).not.toContain("deploy:deploy");
    }
    if (name === "protect-hold-race") {
      expect(injected).toBe(true);
      expect(calls).toContain("alerts:send");
    }
    if (name === "disable-hold-race") {
      expect(injected).toBe(true);
      expect(calls.filter((call) => call === "flags:set")).toHaveLength(2);
    }
    if (name === "rollback-hold-race") {
      expect(injected).toBe(true);
      expect(calls).toContain("deploy:rollback");
    }
    if (
      name === "breach" ||
      name === "breach-interrupted" ||
      name === "breach-slow-commit" ||
      name === "alert-failed"
    ) {
      expect(calls).toContain("alerts:send");
      expect(calls).toContain("deploy:rollback");
      const changed = history.map((event) => {
        if (event.type !== "launch.action-requested") return event;
        const payload = event.payload as {
          request: { capability: string; data: Record<string, unknown> };
        };
        if (payload.request.capability !== "alerts") return event;
        return {
          ...event,
          payload: {
            ...payload,
            request: {
              ...payload.request,
              data: { ...payload.request.data, message: "tampered" },
            },
          },
        };
      });
      expect(() => replayLaunchFacts(changed, fakeAlertDigest)).toThrow(
        "does not match its message",
      );
      const altered = history.map((event) => {
        if (event.type !== "launch.observed") return event;
        const payload = event.payload as {
          key: string;
          observation: { result: Record<string, unknown> };
        };
        if (payload.key !== "disable") return event;
        return {
          ...event,
          payload: {
            ...payload,
            observation: {
              ...payload.observation,
              result: { ...payload.observation.result, percentage: 100 },
            },
          },
        };
      });
      expect(() => replayLaunchFacts(altered, fakeAlertDigest)).toThrow(
        "not supported by its observation",
      );
    }
    if (name === "alert-failed") {
      expect(
        history.some((event) => event.type === "launch.person-requested"),
      ).toBe(true);
      expect(calls.filter((call) => call === "flags:set")).toHaveLength(2);
    }
    if (name === "missing")
      expect(
        history.some((event) => event.type === "launch.person-requested"),
      ).toBe(true);
    if (name === "pre-exposure") {
      expect(calls).not.toContain("metrics:observe");
      expect(
        history.some((event) => event.type === "launch.person-requested"),
      ).toBe(true);
      expect(calls.filter((call) => call === "flags:set")).toHaveLength(1);
    }
    if (name === "deploy-timeout" || name === "deploy-response-lost") {
      expect(calls.filter((call) => call === "deploy:deploy")).toHaveLength(1);
      expect(
        await runLaunch(ports, start, "change-plan/1", {
          kind: "known",
          unresolved: [],
        }),
      ).toBe("hold");
      expect(calls.filter((call) => call === "deploy:deploy")).toHaveLength(1);
    }
  });
}

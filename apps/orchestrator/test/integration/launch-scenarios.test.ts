import { cp, mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { createPostgresContentStore } from "@quatilo/content-store";
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import { alertDigest } from "../../src/adapters/alert-message-digest.ts";
import { createCapabilityPlugins } from "../../src/adapters/capability-plugins.ts";
import { createLogFacts } from "../../src/adapters/log-facts.ts";
import { createPostgresContent } from "../../src/adapters/postgres-content.ts";
import { createPostgresOrchestratorStore } from "../../src/adapters/postgres-orchestrator-store.ts";
import { systemClock } from "../../src/adapters/system-clock.ts";
import { runLaunch } from "../../src/app/launch-run.ts";
import { isFactReadRefused } from "../../src/domain/facts.ts";
import {
  invokeLaunchAction,
  recordLaunchFact,
  replayLaunchFacts,
} from "../../src/app/launch.ts";
import { studioFlowFacts, uuid } from "../../src/testing/fixtures.ts";
import { pool, recreate, urlAs } from "./setup.ts";

const components = pool(urlAs("components"));
const studio = pool(urlAs("studio"));
const roots: string[] = [];
afterAll(async () => {
  await Promise.all(
    roots.map((root) => rm(root, { recursive: true, force: true })),
  );
});

for (const [name, value, expected] of [
  ["healthy", 1, "finished"],
  ["breach", 10, "rolled-back"],
  ["missing", null, "hold"],
] as const) {
  test(`installed providers run and replay ${name}`, async () => {
    await recreate();
    const root = await mkdtemp(join(tmpdir(), "quatilo-launch-simulation-"));
    roots.push(root);
    const workspace = join(root, "workspace");
    const modules = join(workspace, "node_modules");
    const state = join(root, "state");
    await mkdir(join(workspace, "plugins"), { recursive: true });
    await mkdir(join(modules, "@quatilo"), { recursive: true });
    await mkdir(state, { recursive: true });
    for (const name of ["deploy-plugin", "orchestrator-plugin-flags"])
      await cp(
        join(process.cwd(), "packages", name),
        join(modules, "@quatilo", name),
        { recursive: true },
      );
    await symlink(
      join(process.cwd(), "packages/contracts"),
      join(modules, "@quatilo/contracts"),
    );
    for (const name of ["metrics-disk", "alerts-disk-plugin"])
      await cp(join(process.cwd(), "examples", name), join(modules, name), {
        recursive: true,
      });
    const build = Bun.spawn(
      [
        process.execPath,
        "scripts/build-experiment-plugins.ts",
        join(root, "built"),
      ],
      { stdout: "ignore", stderr: "pipe" },
    );
    if ((await build.exited) !== 0)
      throw new Error(await new Response(build.stderr).text());
    await cp(
      join(root, "built", "experiment-disk"),
      join(modules, "experiment-disk"),
      { recursive: true },
    );
    const now = new Date().toISOString();
    const metricsFile = join(root, "metrics.json");
    await writeFile(metricsFile, JSON.stringify({ now, observations: [] }));
    const variables = {
      DEPLOY_STATE_DIR: join(state, "deploy"),
      QUATILO_FLAGS_STATE: join(state, "flags"),
      EXPERIMENTS_DIRECTORY: join(state, "experiments"),
      METRICS_SCENARIO_FILE: metricsFile,
      ALERTS_PATH: join(state, "alerts"),
      ALERTS_TIME: now,
    };
    for (const path of [
      variables.DEPLOY_STATE_DIR,
      variables.QUATILO_FLAGS_STATE,
      variables.EXPERIMENTS_DIRECTORY,
      variables.ALERTS_PATH,
    ])
      await mkdir(path, { recursive: true });
    await writeFile(
      join(workspace, "plugins/plugins.yaml"),
      `version: 1
plugins:
  - capability: deploy
    package: "@quatilo/deploy-plugin"
    version: 1
    variables: [DEPLOY_STATE_DIR]
    timeoutMs: 5000
  - capability: flags
    package: "@quatilo/orchestrator-plugin-flags"
    version: 1
    variables: [QUATILO_FLAGS_STATE]
    timeoutMs: 5000
  - capability: experiments
    package: experiment-disk
    version: 1
    variables: [EXPERIMENTS_DIRECTORY]
    timeoutMs: 5000
  - capability: metrics
    package: metrics-disk
    version: 1
    variables: [METRICS_SCENARIO_FILE]
    timeoutMs: 5000
  - capability: alerts
    package: alerts-disk-plugin
    version: 1
    variables: [ALERTS_PATH, ALERTS_TIME]
    timeoutMs: 5000
`,
    );
    const host = await createCapabilityPlugins(
      workspace,
      variables,
      systemClock,
    );
    const calls: string[] = [];
    const capabilities = {
      generation: host.generation,
      async invoke(request: Parameters<typeof host.invoke>[0]) {
        calls.push(`${request.capability}:${request.operation}`);
        if (request.capability === "metrics") {
          const data = request.data as { windowEnd: string };
          await writeFile(
            metricsFile,
            JSON.stringify({
              now: request.now,
              observations:
                value === null
                  ? []
                  : [
                      {
                        availableAt: data.windowEnd,
                        observation: {
                          ...data,
                          value,
                          source: "simulation",
                          observedAt: data.windowEnd,
                        },
                      },
                    ],
            }),
          );
        }
        return host.invoke(request);
      },
    };
    const store = createPostgresOrchestratorStore(components);
    if (name === "healthy") {
      let release = () => {};
      let entered = () => {};
      const inside = new Promise<void>((resolve) => {
        entered = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const first = store.transaction(async (tx) => {
        await store.lockLaunch(tx, "concurrency-proof");
        entered();
        await gate;
        return { commit: true, result: "first" };
      });
      await inside;
      try {
        const second = await store.transaction(async (tx) => {
          const [row] =
            await tx`select pg_try_advisory_xact_lock(hashtextextended(${`quatilo.launch:concurrency-proof`}, 0)) as locked`;
          return { commit: true, result: row?.locked };
        });
        expect(second).toBe(false);
      } finally {
        release();
      }
      expect(await first).toBe("first");
    }
    const facts = createLogFacts(components);
    const content = createPostgresContent(components);
    const policy = {
      service: "shop",
      environment: "test",
      version: "v2",
      previousVersion: "v1",
      flag: "checkout",
      metric: "errors",
      alertId: "guardrail",
      alertMessage: "simulated breach",
      stages: [10, 100],
      threshold: 5,
      maxAgeMs: 600000,
      windowMs: 1,
      experiment: { name: "experiment", variants: ["a", "b"] },
      irreversibleEffects: [],
      responsible: "simulated-person",
    };
    const written = await createPostgresContentStore(components).write(
      new TextEncoder().encode(JSON.stringify(policy)),
    );
    if (written.kind !== "written")
      throw new Error("cannot store simulated policy");
    const artifact = `art-${name}`;
    const flowRun = `fr-${name}`;
    const approvals = studioFlowFacts({
      artifact,
      flowRun,
      flow: "change",
      from: name === "healthy" ? 100 : name === "breach" ? 200 : 300,
      steps: [
        { step: "plan", files: [{ path: "launch.json", hash: written.hash }] },
      ],
    });
    await studio.begin(async (tx) => {
      const result = await writeFacts(postgresFactStore(studio), tx, approvals);
      if (isFactWriteRefused(result))
        throw new Error("simulated approval refused");
    });
    let next = name === "healthy" ? 10000 : name === "breach" ? 20000 : 30000;
    const ids = { next: () => uuid(next++) };
    const launch = ids.next();
    const start = {
      id: ids.next(),
      type: "launch.started",
      version: 1,
      time: now,
      producer: "orchestrator",
      actor: { kind: "component", id: "orchestrator" },
      artifact,
      payload: {
        launch,
        policyVersion: "v1",
        approvedVersion: "change-plan/1",
        policyFile: "launch.json",
        policy,
      },
    };
    const ports = {
      store,
      facts,
      content,
      capabilities,
      alertDigest,
      clock: systemClock,
      ids,
    };
    expect(
      (
        await Promise.all([
          recordLaunchFact(ports, start, "change-plan/1"),
          recordLaunchFact(ports, start, "change-plan/1"),
        ])
      ).toSorted(),
    ).toEqual(["existing", "recorded"]);
    expect(
      await runLaunch(ports, start, "change-plan/1", {
        kind: "known",
        unresolved: [],
      }),
    ).toBe(expected);
    expect(calls.filter((call) => call === "deploy:deploy")).toHaveLength(1);
    const history = await store.transaction(async (tx) => ({
      commit: false,
      result: await store.launchHistory(tx, launch),
    }));
    const decision = "launch.decision-made";
    const action = [
      "launch.action-requested",
      "launch.observed",
      "launch.action-observed",
    ];
    const prefix = [
      "launch.started",
      decision,
      ...action,
      decision,
      ...action,
      decision,
      ...action,
      decision,
      "launch.observed",
      decision,
      decision,
    ];
    const suffix =
      name === "healthy"
        ? [
            ...action,
            decision,
            "launch.observed",
            decision,
            decision,
            "launch.finished",
          ]
        : name === "breach"
          ? [...action, ...action, ...action, decision, "launch.finished"]
          : ["launch.person-requested"];
    expect(history.map((fact) => fact.type)).toEqual([...prefix, ...suffix]);
    const recorded = await store.transaction(async (tx) => ({
      commit: false,
      result: await facts.ofArtifact(tx, artifact),
    }));
    if (isFactReadRefused(recorded)) throw new Error("expected valid facts");
    expect(
      recorded
        .filter((fact) => fact.type.startsWith("launch."))
        .map((fact) => fact.type),
    ).toEqual(history.map((fact) => String(fact.type)));
    const replay = replayLaunchFacts(history, alertDigest);
    expect(replay.outcome).toBe(expected);
    expect(replay.decisions.length).toBeGreaterThan(0);
    if (name === "healthy") {
      const otherLaunch = ids.next();
      const otherStart = {
        ...start,
        id: ids.next(),
        payload: { ...start.payload, launch: otherLaunch },
      };
      await recordLaunchFact(ports, otherStart, "change-plan/1");
      const intent = {
        ...otherStart,
        id: ids.next(),
        type: "launch.action-requested",
        payload: {
          launch: otherLaunch,
          policyVersion: "v1",
          key: "experiment",
          request: {
            capability: "experiments",
            operation: "configure",
            data: {
              experiment: "experiment",
              variants: ["a", "b"],
              operationId: `${otherLaunch}:experiment`,
            },
          },
          experimentHistory: { kind: "known", unresolved: [] },
        },
      };
      expect(
        (
          await Promise.all([
            recordLaunchFact(ports, intent, "change-plan/1"),
            recordLaunchFact(
              ports,
              { ...intent, id: ids.next() },
              "change-plan/1",
            ),
          ])
        ).toSorted(),
      ).toEqual(["existing", "recorded"]);
      const interruptedLaunch = ids.next();
      const interruptedStart = {
        ...otherStart,
        id: ids.next(),
        payload: { ...otherStart.payload, launch: interruptedLaunch },
      };
      await recordLaunchFact(ports, interruptedStart, "change-plan/1");
      const interruptedIntent = {
        ...intent,
        id: ids.next(),
        payload: {
          ...intent.payload,
          launch: interruptedLaunch,
          request: {
            ...intent.payload.request,
            data: {
              ...intent.payload.request.data,
              operationId: `${interruptedLaunch}:experiment`,
            },
          },
        },
      };
      let enter = () => {};
      let release = () => {};
      const entered = new Promise<void>((resolve) => {
        enter = resolve;
      });
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      const operations: string[] = [];
      const guarded = {
        ...ports,
        capabilities: {
          generation: host.generation,
          async invoke(request: Parameters<typeof host.invoke>[0]) {
            operations.push(request.operation);
            if (request.operation === "configure") {
              enter();
              await gate;
              return {
                kind: "ok" as const,
                data: {
                  ...(request.data as Record<string, unknown>),
                  state: "applied",
                  observedAt: request.now,
                },
              };
            }
            return {
              kind: "hold" as const,
              reason: "unknown" as const,
              effectMayHaveHappened: false,
            };
          },
        },
      };
      const first = invokeLaunchAction(
        guarded,
        interruptedIntent,
        "change-plan/1",
        policy.maxAgeMs,
      );
      await entered;
      try {
        expect(
          await invokeLaunchAction(
            guarded,
            interruptedIntent,
            "change-plan/1",
            policy.maxAgeMs,
          ),
        ).toBe("hold");
      } finally {
        release();
      }
      expect(await first).toBe("confirmed");
      expect(operations).toEqual(["configure", "observe"]);
    }
    console.log(
      `\n${name}: ${expected} (simulated; approvals and delivery are not real)`,
    );
    for (const fact of history) console.log(JSON.stringify(fact));
    console.log(`Replay: ${JSON.stringify(replay.decisions)}`);
  }, 120000);
}

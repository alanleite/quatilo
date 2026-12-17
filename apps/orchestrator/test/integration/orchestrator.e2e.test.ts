// End to end, with no model and no network (SC-001, SC-002): Studio's and the
// Orchestrator's real processes on the test database; people approve
// a `change` flow through the Studio API; the Orchestrator starts
// `implement`; this test plays the Runner on the real queue over two local
// bare repositories, `api` and `web`, which depends on `api`; GitHub is the
// local stand-in, whose merges merge the branch into `main` of the bare
// repository. Most tests simulate the Runner and GitHub; the library test also
// starts the real Runner with a synthetic session and credentials. The
// stale approval is written as Studio's facts directly, since Studio cannot
// produce one.
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import {
  isFactWriteRefused,
  postgresFactStore,
  writeFacts,
} from "@quatilo/fact-log";
import { allFacts } from "@quatilo/fact-log/testing";
import { dump } from "js-yaml";
import { createFakeCodeHost } from "../../src/testing/code-host.fake.ts";
import {
  implementYaml,
  listenerYaml,
  studioFlowFacts,
} from "../../src/testing/fixtures.ts";
import { type StandIn, startStandIn } from "./github-stand-in.ts";
import {
  bareRepository,
  type Claimed,
  commitOnMain,
  git,
  mergeOnHost,
  type Play,
  runnerPlayer,
  type Service,
} from "./runner-player.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";

const orchestratorMain = resolve(import.meta.dir, "launch-server.ts");
const studioMain = resolve(import.meta.dir, "../../../studio/src/main.ts");
const repository = resolve(import.meta.dir, "../../../..");
const pinnedImage =
  "ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a";
const token = "github_pat_e2e_secret_never_shown";
const root = mkdtempSync(join(tmpdir(), "orchestrator-e2e-"));
const workspace = join(root, "workspace");
const clockPath = join(workspace, "launch-test-clock");
const readingsPath = join(workspace, "launch-test-readings");
const journalPath = join(workspace, "launch-test-effects.jsonl");
const inspect = admin();
const components = pool(urlAs("components"));
const studioPool = pool(urlAs("studio"));

const { control, host } = createFakeCodeHost(token);
let standIn: StandIn;
let services: Service[] = [];
let studio: ReturnType<typeof Bun.spawn>;
let orchestrator: ReturnType<typeof Bun.spawn>;
let orchestratorLog = "";
let studioLog = "";
let player: ReturnType<typeof runnerPlayer>;
let studioUrl = "";
let bearer = "";
let outsiderBearer = "";

async function waitFor<T>(
  read: () => Promise<T>,
  done: (v: T) => boolean,
  ms = 30_000,
): Promise<T> {
  const until = Date.now() + ms;
  for (;;) {
    const value = await read();
    if (done(value)) return value;
    if (Date.now() > until)
      throw new Error(
        `timed out; last value: ${JSON.stringify(value)}\n${studioLog}\n${orchestratorLog}`,
      );
    await Bun.sleep(100);
  }
}

async function freePort(): Promise<number> {
  const probe = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(),
  });
  const port = probe.port as number;
  probe.stop(true);
  return port;
}

function writeWorkspace(apiUrl: string) {
  const write = (path: string, content: string) => {
    mkdirSync(dirname(join(workspace, path)), { recursive: true });
    writeFileSync(join(workspace, path), content);
  };
  const form = (id: string) => ({
    id,
    name: id,
    skills: { revision: "revise-step" },
    fields: [
      {
        name: "notes",
        component: "textarea",
        props: { label: "Notes" },
        readOnly: true,
      },
    ],
    rule: { minPeople: 1, roles: ["engineering"] },
  });
  write(
    "catalog.yaml",
    dump({
      components: {
        textarea: {
          description: "Several lines of free text.",
          value: "value",
          props: {
            label: { type: "string", required: true },
            value: { type: "string" },
          },
        },
      },
    }),
  );
  write(
    "studio.yaml",
    dump({
      version: 1,
      session: {
        contextLimit: 100000,
        timeoutSeconds: 600,
      },
    }),
  );
  write(
    "teams/team.yaml",
    dump({
      version: 1,
      members: [
        {
          email: "bea@example.com",
          name: "Bea",
          username: "bea",
          roles: ["engineering"],
        },
        {
          email: "pat@example.com",
          name: "Pat",
          username: "pat",
          roles: ["product"],
        },
      ],
    }),
  );
  write(
    "flows/change.yaml",
    dump({
      version: 1,
      id: "change",
      name: "Change",
      steps: [form("spec"), form("plan")],
    }),
  );
  write(
    "flows/ship.yaml",
    dump({
      version: 1,
      id: "ship",
      name: "Ship",
      steps: [form("spec"), form("plan")],
      reopen: { roles: ["engineering"] },
    }),
  );
  write(
    "flows/other.yaml",
    dump({ version: 1, id: "other", name: "Other", steps: [form("spec")] }),
  );
  write(
    "flows/rollout.yaml",
    dump({
      version: 1,
      id: "rollout",
      name: "Rollout",
      steps: [
        {
          ...form("spec"),
          rollout: true,
          skills: { start: "write-spec", revision: "revise-spec" },
          rule: { minPeople: 2, roles: ["product", "engineering"] },
        },
      ],
    }),
  );
  write("listeners/implement-after-change.yaml", dump(listenerYaml));
  const execution = structuredClone(implementYaml);
  const firstSession = execution.steps[0]?.session;
  if (!firstSession) throw new Error("missing session");
  delete (firstSession as { model?: string }).model;
  firstSession.skill = "library-proof";
  write("executions/implement.yaml", dump(execution));
  write(
    "listeners/implement-after-ship.yaml",
    dump({
      ...listenerYaml,
      id: "implement-after-ship",
      flow: "ship",
      do: [{ execute: "implement-open" }],
    }),
  );
  write(
    "executions/implement-open.yaml",
    dump({
      ...execution,
      id: "implement-open",
      steps: execution.steps.filter((step) => step.id !== "merge"),
    }),
  );
  write(
    "listeners/rollout.yaml",
    dump({
      ...listenerYaml,
      id: "rollout-implementation",
      flow: "rollout",
      do: [{ execute: "implement-rollout" }],
    }),
  );
  write(
    "executions/implement-rollout.yaml",
    dump({
      ...execution,
      id: "implement-rollout",
      rollout: { flow: "rollout", step: "spec" },
    }),
  );
  write(
    "models.yaml",
    dump({
      version: 1,
      default: { model: "synthetic/main", thinking: "high" },
      fallback: { model: "synthetic/go", thinking: "low" },
    }),
  );
  write(
    "opencode.json",
    JSON.stringify({ provider: { synthetic: {}, openrouter: {} } }),
  );
  write(
    "services/api.yaml",
    dump({
      version: 1,
      id: "api",
      repository: "https://github.com/example/api.git",
      branch: "main",
      launchGuardrail: {
        metric: "service-errors",
        worseWhen: "higher",
        limit: 5,
        minimumSample: 1,
        anomalyRules: [],
      },
    }),
  );
  write(
    "services/web.yaml",
    dump({
      version: 1,
      id: "web",
      repository: "https://github.com/example/web.git",
      branch: "main",
      dependsOn: ["api"],
    }),
  );
  for (const skill of [
    "library-proof",
    "implement-plan",
    "validate-change",
    "write-spec",
    "revise-spec",
  ])
    write(
      `.opencode/skills/${skill}/SKILL.md`,
      `---\nname: ${skill}\ndescription: test\n---\n`,
    );
  write(".opencode/.gitignore", "*\n");
  write(".gitignore", ".env\n");
  write(
    "orchestrator.yaml",
    dump({ codeHost: { apiUrl }, mergePollSeconds: 0.2 }),
  );
  write(".env", `QUATILO_GITHUB_TOKEN="${token}"\n`);
  write("launch-test-clock", new Date().toISOString());
  write("launch-test-readings", "healthy");
  write("launch-test-effects.jsonl", "");
  const plugins = ["flags", "metrics", "experiments", "alerts"].map(
    (capability) => {
      const name = `fixture-${capability}`;
      const path = `node_modules/${name}`;
      write(
        `${path}/package.json`,
        JSON.stringify({
          name,
          type: "module",
          quatilo: { capability, version: 1, variables: [], entry: "index.ts" },
        }),
      );
      write(
        `${path}/index.ts`,
        readFileSync(join(import.meta.dir, "launch-provider.ts"), "utf8"),
      );
      return {
        capability,
        package: name,
        version: 1,
        variables: [],
        timeoutMs: 2_000,
      };
    },
  );
  write("plugins/plugins.yaml", dump({ version: 1, plugins }));
}

const env = (user: "studio" | "components") => ({
  ...process.env,
  DATABASE_URL: urlAs(user),
});

async function startOrchestrator() {
  const current = Bun.spawn(["bun", orchestratorMain, workspace], {
    env: env("components"),
    stdout: "ignore",
    stderr: "pipe",
  });
  orchestrator = current;
  const expected = orchestratorLog.length;
  void (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of current.stderr as ReadableStream<Uint8Array>)
      orchestratorLog += decoder.decode(chunk);
  })();
  await waitFor(
    async () => orchestratorLog.slice(expected),
    (log) => log.includes("reads facts after"),
  );
}

async function api(
  method: string,
  path: string,
  body?: unknown,
  token = bearer,
) {
  const response = await fetch(`${studioUrl}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return {
    status: response.status,
    body: (await response.json().catch(() => ({}))) as Record<string, unknown>,
  };
}

function mergeInFixture(pull: { repository: string; branch: string }) {
  const service = services.find((s) => s.url === pull.repository);
  if (service === undefined)
    throw new Error(`no bare repository for ${pull.repository}`);
  return mergeOnHost(service.bare, pull.branch);
}

beforeAll(async () => {
  await recreate();
  const repos = join(root, "repos");
  mkdirSync(repos);
  services = [
    {
      id: "api",
      url: "https://github.com/example/api.git",
      bare: bareRepository(repos, "api", "api.txt", "start\n"),
    },
    {
      id: "web",
      url: "https://github.com/example/web.git",
      bare: bareRepository(repos, "web", "web.txt", "start\n"),
    },
  ];
  control.onMerge(mergeInFixture);
  standIn = startStandIn(control);
  writeWorkspace(standIn.url);
  player = runnerPlayer(components, services, control);

  const port = await freePort();
  studioUrl = `http://127.0.0.1:${port}`;
  studio = Bun.spawn(
    [
      "bun",
      studioMain,
      "serve",
      "--workspace",
      workspace,
      "--port",
      String(port),
    ],
    {
      env: env("studio"),
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  (async () => {
    const decoder = new TextDecoder();
    for await (const chunk of studio.stderr as ReadableStream<Uint8Array>)
      studioLog += decoder.decode(chunk);
  })();
  await waitFor(
    () =>
      fetch(`${studioUrl}/catalog`).then(
        (r) => r.status,
        () => 0,
      ),
    (s) => s === 401,
  );
  const add = Bun.spawn(
    ["bun", studioMain, "user-add", "bea", "--workspace", workspace],
    {
      env: env("studio"),
      stdin: new TextEncoder().encode("a-long-password\n"),
      stdout: "ignore",
      stderr: "ignore",
    },
  );
  expect(await add.exited).toBe(0);
  const signed = await fetch(`${studioUrl}/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "bea", password: "a-long-password" }),
  });
  bearer = ((await signed.json()) as { token: string }).token;
  const addOutsider = Bun.spawn(
    ["bun", studioMain, "user-add", "pat", "--workspace", workspace],
    {
      env: env("studio"),
      stdin: new TextEncoder().encode("a-long-password\n"),
      stdout: "ignore",
      stderr: "ignore",
    },
  );
  expect(await addOutsider.exited).toBe(0);
  const outsider = await fetch(`${studioUrl}/sessions`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "pat", password: "a-long-password" }),
  });
  expect(outsider.status).toBe(201);
  outsiderBearer = ((await outsider.json()) as { token: string }).token;

  await startOrchestrator();
}, 60_000);

afterAll(async () => {
  orchestrator?.kill("SIGTERM");
  studio?.kill("SIGTERM");
  await Promise.all([orchestrator?.exited, studio?.exited]);
  standIn?.stop();
  player?.cleanUp();
  rmSync(root, { recursive: true, force: true });
});

/** People approve a `change` flow run through the Studio API: spec, then plan. */
async function approvedChange(): Promise<string> {
  return (await approvedFlow("change")).artifact;
}

/** People approve a run of the flow, `change` or `ship`, through the Studio API: spec, then plan. */
async function approvedFlow(
  flow: string,
): Promise<Readonly<{ artifact: string; flowRun: string }>> {
  const started = await api("POST", "/flow-runs", { flow });
  expect(started.status).toBe(201);
  const flowRun = started.body.flowRun as string;
  for (const step of ["spec", "plan"]) {
    const reacted = await api(
      "POST",
      `/flow-runs/${flowRun}/steps/${step}/reactions`,
      {
        version: 1,
        reaction: "approve",
      },
    );
    expect(reacted.body).toEqual({ state: "finished" });
  }
  return { artifact: started.body.artifact as string, flowRun };
}

const storedFacts = (artifact: string) => {
  const store = postgresFactStore(inspect);
  return store.transaction(async (tx) => ({
    commit: false,
    result: await store.ofArtifact(tx, artifact),
  }));
};

type RunFact = { type: string; payload: Record<string, unknown> };
const runFacts = async (artifact: string): Promise<RunFact[]> =>
  (await storedFacts(artifact))
    .filter((fact) => fact.producer === "orchestrator")
    .map((fact) => ({
      type: String(fact.type),
      payload: fact.payload as Record<string, unknown>,
    }));

async function waitUntilRead(artifact: string) {
  const store = postgresFactStore(inspect);
  const latest = await store.transaction(async (tx) => ({
    commit: false,
    result: (await store.ofArtifact(tx, artifact)).at(-1)?.order,
  }));
  if (!latest) throw new Error("artifact has no facts");
  await waitFor(
    () =>
      store.transaction(async (tx) => ({
        commit: false,
        result: await store.lockPosition(tx, "orchestrator"),
      })),
    (position) => position >= latest,
  );
}

/** Plays the artifact's sessions in order until the run ends. */
async function playUntilEnded(
  artifact: string,
  plays: ((claimed: Claimed) => Play)[],
  ended = [
    "execution-run.finished",
    "execution-run.cancelled",
    "execution-run.stopped",
  ],
  reportPullRequests = false,
): Promise<RunFact[]> {
  const queue = [...plays];
  return waitFor(
    async () => {
      await player.playOnce((claimed) => {
        if (claimed.artifact !== artifact)
          throw new Error(`unexpected work for ${claimed.artifact}`);
        const next = queue.shift();
        if (next === undefined)
          throw new Error(`no play left for ${claimed.payload.input.step}`);
        return next(claimed);
      }, reportPullRequests);
      return runFacts(artifact);
    },
    (facts) => facts.some((f) => ended.includes(f.type)),
  );
}

const done = (edits?: Play["edits"]) => () => ({
  edits,
  outcome: { outcome: "done" },
});

async function approveRollout(
  flag: string,
  schedule:
    | { minimumWindowDays: number; checkEveryHours: number }
    | { minimumWindowMinutes: number; checkEveryMinutes: number } = {
    minimumWindowDays: 1,
    checkEveryHours: 1,
  },
  area = "checkout",
): Promise<string> {
  const started = await api("POST", "/flow-runs", { flow: "rollout" });
  expect(started.status).toBe(201);
  const artifact = started.body.artifact as string;
  const step = `/flow-runs/${started.body.flowRun}/steps/spec`;
  const rollout = {
    version: 1,
    area,
    service: "api",
    environment: "test",
    flag,
    experiment: {
      name: area,
      variants: ["control", "treatment"],
      allocations: [50, 50],
      treatment: "treatment",
    },
    productMetric: { name: "orders", minimumSample: 1, anomalyRules: [] },
    protectionMetrics: [
      {
        name: "errors",
        minimumSample: 1,
        anomalyRules: [],
        worseWhen: "higher",
        absoluteLimit: 1,
      },
    ],
    ...schedule,
    decisionCriteria: "Compare orders.",
    irreversibleEffects: [],
  };
  await waitFor(
    () =>
      player.playOnce(() => ({
        files: {
          "fields.json": JSON.stringify({
            fields: [
              {
                name: "notes",
                component: "textarea",
                props: { label: "Notes" },
                readOnly: true,
                required: false,
                value: "Approved definition.",
              },
            ],
          }),
          "spec.md": "# Checkout",
          "rollout.json": JSON.stringify(rollout),
        },
      })),
    (claimed) => claimed?.artifact === artifact,
  );
  const current = await waitFor(
    () => api("GET", step),
    (response) =>
      (response.body.step as { state?: string } | undefined)?.state === "open",
  );
  const reaction = {
    version: 1,
    reaction: "approve",
    selectionRevision: current.body.selectionRevision,
  };
  expect(
    (await api("POST", `${step}/reactions`, reaction, outsiderBearer)).body,
  ).toEqual({ state: "open" });
  expect((await api("POST", `${step}/reactions`, reaction)).body).toEqual({
    state: "finished",
  });
  return artifact;
}

type LaunchFixture = {
  launch: string;
  stage: string;
  reason: string | null;
  nextCheckAt: string;
  exposedAt: string;
  windowEnd: string;
  pending: { id: string; actions: string[] } | null;
  effects: readonly { effect: string; outcome: string }[];
  comparison: unknown;
};
const launchOf = async (artifact: string) =>
  (
    (await api("GET", `/artifacts/${artifact}`)).body.launches as
      | LaunchFixture[]
      | undefined
  )?.[0];

test("GitHub review gates an explicit service merge method", async () => {
  const service = services[0];
  if (!service) throw new Error("missing fixture service");
  const config = join(workspace, "services/api.yaml");
  const original = readFileSync(config, "utf8");
  const before = control.merges().length;
  writeFileSync(config, `${original.trimEnd()}\nmerge:\n  method: squash\n`);
  control.allowMergeMethods(service.url, ["squash"]);
  try {
    const artifact = await approvedChange();
    await waitFor(
      () =>
        player.playOnce(done({ api: { "reviewed.txt": "Reviewed change\n" } })),
      (claimed) => claimed?.artifact === artifact,
    );
    const pull = control
      .pulls()
      .find(({ branch }) => branch === `quatilo/${artifact}`);
    if (!pull) throw new Error("missing fixture pull request");
    control.patch(service.url, pull.number, { review: "required" });
    await playUntilEnded(artifact, [done()], ["execution-review.wait-changed"]);
    expect(
      (await runFacts(artifact)).find(
        ({ type }) => type === "execution-review.wait-changed",
      )?.payload,
    ).toMatchObject({ waiting: true });
    expect(control.merges()).toHaveLength(before);
    control.patch(service.url, pull.number, {
      review: "changes-requested",
      checks: [{ name: "ci", state: "pending" }],
    });
    const afterChange = standIn.requests().length;
    await waitFor(
      async () => standIn.requests().slice(afterChange),
      (calls) =>
        calls.some(({ path }) => path.includes(`/commits/${pull.head}/status`)),
    );
    expect(control.merges()).toHaveLength(before);
    control.patch(service.url, pull.number, { review: "approved" });
    await waitFor(
      () => runFacts(artifact),
      (facts) =>
        facts.some(
          ({ type, payload }) =>
            type === "execution-review.wait-changed" &&
            payload.waiting === false,
        ),
    );
    expect(control.merges()).toHaveLength(before);
    control.patch(service.url, pull.number, {
      checks: [{ name: "ci", state: "passed" }],
    });
    await waitFor(
      () => runFacts(artifact),
      (facts) => facts.some(({ type }) => type === "execution-run.finished"),
    );
    expect(control.merges().slice(before)).toEqual([
      expect.objectContaining({ number: pull.number, method: "squash" }),
    ]);
  } finally {
    control.allowMergeMethods(service.url, ["merge", "squash", "rebase"]);
    writeFileSync(config, original);
  }
});

test.each(["ready", "absent", "external", "person", "healthy"] as const)(
  "rollout gate on Studio approval, local providers and the code host stand-in: %s",
  async (scenario) => {
    const artifact = await approveRollout(
      scenario === "absent"
        ? "absent"
        : scenario === "person"
          ? "checkout-person"
          : "checkout",
      {
        minimumWindowDays: 1,
        checkEveryHours: scenario === "healthy" ? 23 : 1,
      },
    );
    const effectsBeforeMerge = readFileSync(journalPath, "utf8");
    const before = control.merges().length;
    await waitFor(
      () =>
        player.playOnce(
          done({
            api: { [`rollout-${scenario}.txt`]: "API change\n" },
            web: { [`rollout-${scenario}.txt`]: "Web change\n" },
          }),
        ),
      (claimed) => claimed?.artifact === artifact,
    );
    if (scenario === "external") {
      const pull = control
        .pulls()
        .find(
          (p) =>
            p.branch === `quatilo/${artifact}` &&
            p.repository === services[0]?.url,
        );
      if (!pull) throw new Error("missing first pull request");
      expect(
        await host.merge(pull.repository, pull.number, pull.head),
      ).toHaveProperty("merged");
    }
    expect(readFileSync(journalPath, "utf8")).toBe(effectsBeforeMerge);
    const finish = () =>
      playUntilEnded(
        artifact,
        [done()],
        ["launch.admission-requested", "execution-rollout.wait-changed"],
      );
    const facts =
      scenario === "ready"
        ? await inspect.begin(async (tx) => {
            await tx`select pg_advisory_xact_lock(hashtextextended('quatilo.launch:managed-launch-controller', 0))`;
            const finished = await finish();
            expect(await launchOf(artifact)).toBeUndefined();
            expect(readFileSync(journalPath, "utf8")).toBe(effectsBeforeMerge);
            expect(
              (await api("POST", `/artifacts/${artifact}/archive`)).status,
            ).toBe(409);
            orchestrator.kill("SIGKILL");
            await orchestrator.exited;
            return finished;
          })
        : await finish();
    if (scenario === "ready") await startOrchestrator();
    expect(facts.some(({ type }) => type === "launch.started")).toBe(false);
    if (
      scenario === "ready" ||
      scenario === "person" ||
      scenario === "healthy"
    ) {
      expect(control.merges()).toHaveLength(before + 2);
      const admission = facts.filter(
        ({ type }) => type === "launch.admission-requested",
      );
      expect(admission).toHaveLength(1);
      expect(admission[0]?.payload).toMatchObject({
        executionRun: facts[0]?.payload.executionRun,
        approved: { flow: "rollout", step: "spec", version: 1 },
        pulls: [{ service: "api" }, { service: "web" }],
      });
      const observing = await waitFor(
        () => launchOf(artifact),
        (run) => run?.stage === "observing",
      );
      if (!observing) throw new Error("launch did not start");
      expect((await api("POST", `/artifacts/${artifact}/archive`)).status).toBe(
        409,
      );
      const due = observing.nextCheckAt;
      orchestrator.kill("SIGTERM");
      expect(await orchestrator.exited).toBe(0);
      writeFileSync(clockPath, due);
      writeFileSync(readingsPath, scenario === "ready" ? "breach" : "missing");
      await startOrchestrator();
      if (scenario === "healthy") {
        const held = await waitFor(
          () => launchOf(artifact),
          (run) => run?.stage === "held",
        );
        if (!held?.pending)
          throw new Error("the invalid interval did not hold the launch");
        const final = held.nextCheckAt;
        expect(Date.parse(final) - Date.parse(due)).toBe(3_600_000);
        writeFileSync(readingsPath, "missing-product");
        writeFileSync(clockPath, final);
        const missing = await waitFor(
          () => launchOf(artifact),
          (run) =>
            (run?.comparison as { status?: string } | null)?.status ===
            "unavailable",
        );
        if (!missing?.pending)
          throw new Error("comparison failure did not open a request");
        expect(missing.pending.actions).toEqual(["recheck", "disable"]);
        const path = `/artifacts/${artifact}/launches/${missing.launch}/decisions`;
        expect(
          (
            await api("POST", path, {
              request: missing.pending.id,
              action: "promote",
              note: "Missing data",
            })
          ).status,
        ).toBe(409);
        writeFileSync(readingsPath, "healthy");
        expect(
          (
            await api("POST", path, {
              request: missing.pending.id,
              action: "recheck",
            })
          ).status,
        ).toBe(202);
        writeFileSync(
          clockPath,
          new Date(Date.parse(final) + 1_000).toISOString(),
        );
        const awaiting = await waitFor(
          () => launchOf(artifact),
          (run) => run?.stage === "awaiting-comparison",
        );
        if (!awaiting?.pending)
          throw new Error("the final check did not complete");
        expect(awaiting.comparison).toMatchObject({
          status: "ready",
          metric: "orders",
          criteria: "Compare orders.",
          difference: 3,
          groups: [
            { variant: "control", value: 0, sampleCount: 100 },
            { variant: "treatment", value: 3, sampleCount: 100 },
          ],
        });
        const after = await runFacts(artifact);
        const checks = after.filter(
          (fact) => fact.type === "launch.protection-checked",
        );
        expect(checks).toHaveLength(3);
        expect(checks[1]?.payload.windowStart).toBe(
          checks[0]?.payload.windowStart,
        );
        expect(awaiting.pending.actions).toEqual([
          "promote",
          "disable",
          "recheck",
        ]);
        writeFileSync(clockPath, awaiting.nextCheckAt);
        await waitFor(
          () => launchOf(artifact),
          (run) =>
            run?.stage === "awaiting-comparison" &&
            run.nextCheckAt !== awaiting.nextCheckAt,
        );
        expect(
          (await runFacts(artifact)).filter(
            (fact) => fact.type === "launch.protection-checked",
          ),
        ).toHaveLength(4);
        expect(
          readFileSync(journalPath, "utf8")
            .slice(effectsBeforeMerge.length)
            .trim()
            .split("\n"),
        ).toHaveLength(2);
        const reviewed = awaiting.pending.id;
        const promotion = {
          request: reviewed,
          action: "promote",
          note: "The treatment meets the criteria.",
        };
        expect(
          (await api("POST", path, promotion, outsiderBearer)).status,
        ).toBe(403);
        writeFileSync(readingsPath, "revised-product");
        expect((await api("POST", path, promotion)).status).toBe(202);
        const revised = await waitFor(
          () => launchOf(artifact),
          (run) =>
            run?.stage === "awaiting-comparison" &&
            run.pending?.id !== reviewed,
        );
        if (!revised?.pending)
          throw new Error("the changed comparison did not open a new request");
        expect(revised.comparison).toMatchObject({
          groups: [{ sampleCount: 100 }, { sampleCount: 101 }],
        });
        expect((await api("POST", path, promotion)).status).toBe(409);
        writeFileSync(readingsPath, "late-promotion");
        const answers = await Promise.all(
          [1, 2].map(() =>
            api("POST", path, { ...promotion, request: revised.pending?.id }),
          ),
        );
        expect(answers.map((answer) => answer.status).sort()).toEqual([
          202, 409,
        ]);
        const unresolved = await waitFor(
          () => launchOf(artifact),
          (run) =>
            run?.effects.some(
              ({ effect, outcome }) =>
                effect === "promote" && outcome === "unknown",
            ) ?? false,
        );
        if (!unresolved)
          throw new Error("the unsettled promotion was not recorded");
        expect(unresolved.stage).toBe("promoting");
        const next = await approveRollout("checkout", {
          minimumWindowDays: 1,
          checkEveryHours: 23,
        });
        await playUntilEnded(
          next,
          [
            done({ api: { "comparison-next.txt": "Waiting launch\n" } }),
            done(),
          ],
          ["launch.admission-requested"],
        );
        await waitFor(
          () => launchOf(next),
          (run) => run?.reason?.includes("holding this area") ?? false,
        );
        orchestrator.kill("SIGTERM");
        expect(await orchestrator.exited).toBe(0);
        await startOrchestrator();
        expect(await launchOf(artifact)).toEqual(unresolved);
        expect(await launchOf(next)).toMatchObject({
          stage: "queued",
          effects: [],
        });
        writeFileSync(readingsPath, "late-promotion-service-breach");
        writeFileSync(clockPath, unresolved.nextCheckAt);
        await waitFor(
          () => launchOf(artifact),
          (run) => run?.pending?.actions.includes("service-reversal") ?? false,
        );
        const lastProtection = (await runFacts(artifact)).findLast(
          ({ type }) => type === "launch.protection-checked",
        );
        expect(lastProtection?.payload).toMatchObject({
          serviceBreach: true,
          groupBreach: false,
          readings: [expect.objectContaining({ variant: null, value: 10 })],
        });
        writeFileSync(readingsPath, "healthy");
        const resumed = Date.parse(readFileSync(clockPath, "utf8")) + 60_000;
        writeFileSync(clockPath, new Date(resumed).toISOString());
        const serviceHold = await waitFor(
          () => launchOf(artifact),
          (run) =>
            run?.effects.some(
              ({ effect, outcome }) =>
                effect === "promote" && outcome === "confirmed",
            ) ?? false,
        );
        if (!serviceHold?.pending) throw new Error("the service hold was lost");
        expect(serviceHold.stage).toBe("promoting");
        expect(
          serviceHold.effects.some(
            ({ effect }) => effect === "end" || effect === "disable",
          ),
        ).toBe(false);
        expect(
          (
            await api("POST", path, {
              request: serviceHold.pending.id,
              action: "recheck",
            })
          ).status,
        ).toBe(202);
        const promoted = await waitFor(
          () => launchOf(artifact),
          (run) => run?.stage === "promoted",
        );
        expect(promoted?.effects).toEqual([
          { effect: "configure", outcome: "confirmed" },
          { effect: "target", outcome: "confirmed" },
          { effect: "promote", outcome: "confirmed" },
          { effect: "end", outcome: "confirmed" },
        ]);
        const launchEffects = (await runFacts(artifact)).filter(
          ({ type }) => type === "launch.effect-recorded",
        );
        expect(
          launchEffects
            .filter(({ payload }) => payload.outcome === "requested")
            .map(({ payload }) => payload.operationId),
        ).toEqual(
          ["configure", "target", "promote", "end"].map(
            (effect) => `${promoted?.launch}:${effect}`,
          ),
        );
        expect(
          (await api("POST", `/artifacts/${artifact}/archive`)).status,
        ).toBe(204);
        writeFileSync(clockPath, new Date(resumed + 1_000).toISOString());
        await waitFor(
          () => launchOf(next),
          (run) => run?.stage === "observing",
        );
        return;
      }
      if (scenario === "ready") {
        await waitFor(
          () => launchOf(artifact),
          (run) =>
            run?.effects.some(
              (effect) =>
                effect.effect === "disable" && effect.outcome === "unknown",
            ) ?? false,
        );
        orchestrator.kill("SIGTERM");
        expect(await orchestrator.exited).toBe(0);
        writeFileSync(
          clockPath,
          new Date(Date.parse(due) + 60_000).toISOString(),
        );
        await startOrchestrator();
      } else {
        const held = await waitFor(
          () => launchOf(artifact),
          (run) => run?.stage === "held" && run.pending !== null,
        );
        if (!held?.pending) throw new Error("launch had no pending request");
        const needsMe = "/v1/artifacts?needsMe=true&flow=rollout";
        const listed = await waitFor(
          async () =>
            (await api("GET", needsMe)).body.artifacts as { id: string }[],
          (items) => items.some(({ id }) => id === artifact),
        );
        expect(listed).toEqual(
          expect.arrayContaining([
            expect.objectContaining({
              id: artifact,
              pendingLaunches: [
                expect.objectContaining({ launch: held.launch }),
              ],
            }),
          ]),
        );
        expect(
          (await api("GET", needsMe, undefined, outsiderBearer)).body.artifacts,
        ).toEqual([]);
        const path = `/artifacts/${artifact}/launches/${held.launch}/decisions`;
        expect(
          (
            await api(
              "POST",
              path,
              { request: held.pending.id, action: "disable" },
              outsiderBearer,
            )
          ).status,
        ).toBe(403);
        expect(
          (
            await api("POST", path, {
              request: crypto.randomUUID(),
              action: "disable",
            })
          ).status,
        ).toBe(409);
        const submitted = {
          request: held.pending.id,
          action: "disable",
          note: "Disable this test exposure.",
        };
        const answers = await Promise.all([
          api("POST", path, submitted),
          api("POST", path, submitted),
        ]);
        expect(answers.map((answer) => answer.status).sort()).toEqual([
          202, 409,
        ]);
      }
      const protectedLaunch = await waitFor(
        () => launchOf(artifact),
        (run) =>
          run?.stage === "protected" &&
          (scenario === "person" ||
            run.effects.some(
              (effect) =>
                effect.effect === "alert" && effect.outcome === "confirmed",
            )),
      );
      expect(protectedLaunch?.effects).toEqual(
        expect.arrayContaining([
          { effect: "disable", outcome: "confirmed" },
          { effect: "end", outcome: "confirmed" },
        ]),
      );
      const calls = readFileSync(journalPath, "utf8")
        .slice(effectsBeforeMerge.length)
        .trim()
        .split("\n")
        .map(
          (line) =>
            JSON.parse(line) as { capability: string; operation: string },
        );
      expect(calls.map(({ operation }) => operation).sort()).toEqual(
        (scenario === "ready"
          ? ["configureSplit", "setTarget", "set", "end", "send"]
          : ["configureSplit", "setTarget", "set", "end"]
        ).sort(),
      );
      expect(
        calls.findIndex(({ operation }) => operation === "set"),
      ).toBeLessThan(calls.findIndex(({ operation }) => operation === "end"));
      expect(calls.some((call) => call.capability === "deploy")).toBe(false);
      expect(
        (await runFacts(artifact)).filter(
          (fact) => fact.type === "launch.admission-requested",
        ),
      ).toHaveLength(1);
      return;
    }
    expect(control.merges()).toHaveLength(
      before + (scenario === "external" ? 1 : 0),
    );
    expect(
      facts.some(({ type }) => type === "launch.admission-requested"),
    ).toBe(false);
    const kind = scenario === "absent" ? "resource-check" : "external-merge";
    const list = await waitFor(
      async () => {
        const response = await api("GET", "/v1/artifacts?needsMe=true");
        if (response.status !== 200)
          throw new Error(studioLog || JSON.stringify(response));
        return response;
      },
      (response) =>
        (response.body.artifacts as { id: string }[] | undefined)?.some(
          (entry) => entry.id === artifact,
        ) ?? false,
    );
    expect(list.status).toBe(200);
    const view = await api("GET", `/artifacts/${artifact}`);
    expect(view.body.executionRuns).toMatchObject([
      {
        state: "stopped",
        rolloutWait: { kind, reason: expect.any(String) },
        canResolve: true,
      },
    ]);
    const detail = `/artifacts/${artifact}`;
    const held = (await storedFacts(artifact)).findLast(
      ({ type }) => type === "execution-rollout.wait-changed",
    );
    if (!held) throw new Error("no rollout hold recorded");
    const run = String((held.payload as { executionRun: string }).executionRun);
    const note = "Close this rollout without launching.";
    const resolve = `${detail}/execution-runs/${run}/resolve`;
    expect((await api("POST", `${detail}/archive`)).status).toBe(409);
    expect((await api("POST", resolve, { note }, outsiderBearer)).status).toBe(
      403,
    );
    expect((await api("POST", resolve, { note })).status).toBe(202);
    const resolved = await waitFor(
      () => api("GET", detail),
      ({ body }) =>
        (body.executionRuns as { state: string }[])?.[0]?.state === "resolved",
    );
    expect(resolved.body.executionRuns).toMatchObject([
      { id: run, state: "resolved", canResolve: false },
    ]);
    const history = await storedFacts(artifact);
    expect(history).toContainEqual(held);
    expect(history).toContainEqual(
      expect.objectContaining({
        type: "execution-run.resolution-requested",
        causedBy: held.id,
        payload: expect.objectContaining({ note }),
      }),
    );
    expect(
      history.some(({ type }) => type === "launch.admission-requested"),
    ).toBe(false);
    expect(
      (
        (await api("GET", "/v1/artifacts?executionStopped=true")).body
          .artifacts as { id: string }[]
      ).some((entry) => entry.id === artifact),
    ).toBe(false);
    expect((await api("POST", `${detail}/archive`)).status).toBe(204);
    expect(control.merges()).toHaveLength(
      before + (scenario === "external" ? 1 : 0),
    );
  },
  60_000,
);
test("minute protection checks stop at the approved boundary before comparison", async () => {
  const artifact = await approveRollout(
    "short-window-flag",
    {
      minimumWindowMinutes: 10,
      checkEveryMinutes: 3,
    },
    "short-window",
  );
  await playUntilEnded(
    artifact,
    [done({ api: { "short-window.txt": "Short launch window\n" } }), done()],
    ["launch.admission-requested"],
  );
  let launch = await waitFor(
    () => launchOf(artifact),
    (run) => run?.stage === "observing",
  );
  if (!launch) throw new Error("launch did not start");
  const began = Date.parse(launch.exposedAt);
  const at = (minute: number) =>
    new Date(began + minute * 60_000).toISOString();
  expect(launch.windowEnd).toBe(at(10));
  for (const [elapsed, next] of [
    [3, 6],
    [6, 9],
    [9, 10],
  ] as const) {
    expect(launch.nextCheckAt).toBe(at(elapsed));
    writeFileSync(clockPath, at(elapsed));
    launch = await waitFor(
      () => launchOf(artifact),
      (run) => run?.nextCheckAt === at(next),
    );
    if (!launch) throw new Error("launch was lost after a protection check");
    expect(launch).toMatchObject({ stage: "observing", comparison: null });
  }
  writeFileSync(readingsPath, "missing");
  writeFileSync(clockPath, at(10));
  const held = await waitFor(
    () => launchOf(artifact),
    (run) => run?.stage === "held",
  );
  if (!held?.pending)
    throw new Error("missing final protection did not hold the launch");
  expect(held.comparison).toBeNull();
  expect(held.pending.actions).toEqual(["recheck", "disable"]);
  const before = (await runFacts(artifact)).filter(
    ({ type }) => type === "launch.protection-checked",
  );
  expect(before.map(({ payload }) => payload.windowEnd)).toEqual(
    [3, 6, 9, 10].map(at),
  );
  writeFileSync(readingsPath, "healthy");
  const decisions = `/artifacts/${artifact}/launches/${held.launch}/decisions`;
  expect(
    (
      await api("POST", decisions, {
        request: held.pending.id,
        action: "recheck",
      })
    ).status,
  ).toBe(202);
  const ready = await waitFor(
    () => launchOf(artifact),
    (run) => run?.stage === "awaiting-comparison",
  );
  expect(ready?.comparison).toMatchObject({
    status: "ready",
    windowStart: at(0),
    windowEnd: at(10),
  });
}, 45_000);

const failed = (reason: string) => () => ({
  outcome: { outcome: "failed", reason },
});
const fileOnMain = (service: number, file: string) =>
  git(services[service]?.bare as string, "show", `main:${file}`);

test("a restarted controller keeps the queue blocked until late targeting and protection are confirmed", async () => {
  writeFileSync(readingsPath, "late-target");
  const admit = async (name: string, area: string) => {
    const artifact = await approveRollout("fifo-flag", undefined, area);
    await playUntilEnded(
      artifact,
      [done({ api: { [`fifo-${name}.txt`]: `${name}\n` } }), done()],
      ["launch.admission-requested"],
    );
    return artifact;
  };
  const owner = await admit("owner", "checkout-fifo");
  const held = await waitFor(
    () => launchOf(owner),
    (run) => run?.stage === "held",
  );
  if (!held?.pending)
    throw new Error("uncertain targeting did not open a decision");
  expect(held.effects).toContainEqual({ effect: "target", outcome: "unknown" });
  const next = await admit("next", "checkout-fifo");
  const conflict = await admit("conflict", "shipping-fifo");
  const verifyQueue = async () => {
    const [inArea, otherArea] = await Promise.all([
      launchOf(next),
      launchOf(conflict),
    ]);
    expect(inArea).toMatchObject({
      stage: "queued",
      reason: "An earlier launch is holding this area.",
      effects: [],
    });
    expect(otherArea).toMatchObject({
      stage: "queued",
      reason: "Another launch owns this flag or experiment.",
      effects: [],
    });
  };
  await waitFor(
    () => launchOf(conflict),
    (run) => run?.reason?.includes("owns") ?? false,
  );
  await verifyQueue();

  expect(
    (
      await api(
        "POST",
        `/artifacts/${owner}/launches/${held.launch}/decisions`,
        {
          request: held.pending.id,
          action: "disable",
        },
      )
    ).status,
  ).toBe(202);
  const stillWaiting = await waitFor(
    () => launchOf(owner),
    (run) =>
      run?.stage === "protected" ||
      (run?.stage === "protecting" && run.pending !== null),
  );
  expect(stillWaiting).toMatchObject({
    stage: "protecting",
    pending: { actions: ["recheck"] },
    effects: [
      { effect: "configure", outcome: "confirmed" },
      { effect: "target", outcome: "unknown" },
    ],
  });
  await verifyQueue();
  orchestrator.kill("SIGTERM");
  expect(await orchestrator.exited).toBe(0);
  await startOrchestrator();
  expect(await launchOf(owner)).toEqual(stillWaiting);
  await verifyQueue();

  const resumedAt = Date.parse(readFileSync(clockPath, "utf8")) + 60_000;
  writeFileSync(readingsPath, "healthy");
  writeFileSync(clockPath, new Date(resumedAt).toISOString());
  const protectedOwner = await waitFor(
    () => launchOf(owner),
    (run) => run?.stage === "protected",
  );
  expect(protectedOwner?.effects).toEqual(
    expect.arrayContaining([
      { effect: "target", outcome: "confirmed" },
      { effect: "disable", outcome: "confirmed" },
      { effect: "end", outcome: "confirmed" },
    ]),
  );
  const effects = (await runFacts(owner)).filter(
    ({ type }) => type === "launch.effect-recorded",
  );
  expect(
    effects.filter(
      ({ payload }) =>
        payload.effect === "target" && payload.outcome === "requested",
    ),
  ).toHaveLength(1);
  expect(
    effects.findIndex(
      ({ payload }) =>
        payload.effect === "target" && payload.outcome === "confirmed",
    ),
  ).toBeLessThan(
    effects.findIndex(
      ({ payload }) =>
        payload.effect === "disable" && payload.outcome === "requested",
    ),
  );
  writeFileSync(clockPath, new Date(resumedAt + 1_000).toISOString());
  await waitFor(
    () => launchOf(next),
    (run) => run?.stage === "observing",
  );
  expect(await launchOf(conflict)).toMatchObject({
    stage: "queued",
    reason: "Another launch owns this flag or experiment.",
    effects: [],
  });
}, 70_000);

test("only a matching approved flow starts one execution", async () => {
  const change = await api("POST", "/flow-runs", { flow: "change" });
  expect(change.status).toBe(201);
  const artifact = change.body.artifact as string;
  const flowRun = change.body.flowRun as string;
  expect(
    (
      await api("POST", `/flow-runs/${flowRun}/steps/spec/reactions`, {
        version: 1,
        reaction: "approve",
      })
    ).body,
  ).toEqual({ state: "finished" });
  await waitUntilRead(artifact);
  expect(await runFacts(artifact)).toEqual([]);
  expect(
    await inspect`select id from quatilo.work_items where artifact = ${artifact}`,
  ).toHaveLength(0);

  const other = await api("POST", "/flow-runs", { flow: "other" });
  expect(other.status).toBe(201);
  const unmatched = other.body.artifact as string;
  expect(
    (
      await api(
        "POST",
        `/flow-runs/${other.body.flowRun}/steps/spec/reactions`,
        {
          version: 1,
          reaction: "approve",
        },
      )
    ).body,
  ).toEqual({ state: "finished" });
  await waitUntilRead(unmatched);
  expect(await runFacts(unmatched)).toEqual([]);
  expect(
    await inspect`select id from quatilo.work_items where artifact = ${unmatched}`,
  ).toHaveLength(0);

  expect(
    (
      await api("POST", `/flow-runs/${flowRun}/steps/plan/reactions`, {
        version: 1,
        reaction: "approve",
      })
    ).body,
  ).toEqual({ state: "finished" });
  await waitFor(
    () => runFacts(artifact),
    (facts) => facts.some((fact) => fact.type === "execution-step.started"),
  );
  await waitUntilRead(artifact);
  expect(
    (await runFacts(artifact)).filter(
      (fact) => fact.type === "execution-run.started",
    ),
  ).toHaveLength(1);
  expect(
    await inspect`select id from quatilo.work_items where artifact = ${artifact}`,
  ).toHaveLength(1);
  await playUntilEnded(artifact, [
    () => ({
      outcome: { outcome: "needs", need: "input", reason: "proof complete" },
    }),
  ]);
}, 60_000);

describe("an approved plan reaches main, in dependency order (US1, US3, US4)", () => {
  test("the real Runner reads the approved binary after the library changes", async () => {
    const started = await api("POST", "/flow-runs", { flow: "change" });
    const artifact = started.body.artifact as string;
    const flowRun = started.body.flowRun as string;
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]);
    const form = new FormData();
    form.set("name", "reference.png");
    form.set("operationId", crypto.randomUUID());
    form.set("file", new File([bytes], "reference.png", { type: "image/png" }));
    const response = await fetch(`${studioUrl}/artifacts/${artifact}/files`, {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}` },
      body: form,
    });
    expect(response.status).toBe(201);
    const attached = (await response.json()) as {
      id: string;
      selectionRevision: number;
    };
    for (const step of ["spec", "plan"]) {
      const approved = await api(
        "POST",
        `/flow-runs/${flowRun}/steps/${step}/reactions`,
        {
          version: 1,
          reaction: "approve",
          selectionRevision: attached.selectionRevision,
        },
      );
      expect(approved.body).toEqual({ state: "finished" });
    }
    expect(
      (
        await api(
          "PUT",
          `/artifacts/${artifact}/files/${attached.id}/consideration`,
          {
            considered: false,
            operationId: crypto.randomUUID(),
          },
        )
      ).status,
    ).toBe(200);
    const replacement = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 1, 2]);
    const replacementForm = new FormData();
    replacementForm.set("name", "replacement.png");
    replacementForm.set("operationId", crypto.randomUUID());
    replacementForm.set(
      "file",
      new File([replacement], "replacement.png", { type: "image/png" }),
    );
    const replacementResponse = await fetch(
      `${studioUrl}/artifacts/${artifact}/files`,
      {
        method: "POST",
        headers: { authorization: `Bearer ${bearer}` },
        body: replacementForm,
      },
    );
    expect(replacementResponse.status).toBe(201);
    const queued = await waitFor(
      async () =>
        inspect`select id, payload from quatilo.work_items where artifact = ${artifact}`,
      (rows) => rows.length > 0,
      15_000,
    );

    const runnerRoot = resolve(
      import.meta.dir,
      "../../../../.runner-test",
      `library-${process.pid}`,
    );
    const runnerWorkspace = join(runnerRoot, "workspace");
    mkdirSync(runnerRoot, { recursive: true });
    cpSync(
      join(repository, "apps/runner/test/fixtures/workspace"),
      runnerWorkspace,
      { recursive: true },
    );
    mkdirSync(join(runnerWorkspace, "services"), { recursive: true });
    for (const service of services)
      writeFileSync(
        join(runnerWorkspace, "services", `${service.id}.yaml`),
        dump({
          version: 1,
          id: service.id,
          repository: service.bare,
          branch: "main",
          ...(service.id === "web" ? { dependsOn: ["api"] } : {}),
        }),
      );
    mkdirSync(join(runnerWorkspace, ".opencode", "skills", "library-proof"), {
      recursive: true,
    });
    writeFileSync(
      join(runnerWorkspace, ".opencode", "skills", "library-proof", "SKILL.md"),
      "---\nname: library-proof\ndescription: integration test\n---\nRead the approved library file.\n",
    );
    mkdirSync(join(runnerRoot, "runs"), { recursive: true });
    mkdirSync(join(runnerRoot, "cache"), { recursive: true });
    const tokenFile = join(runnerRoot, "token");
    writeFileSync(tokenFile, `${token}\n`);
    const config = join(runnerRoot, "config.json");
    writeFileSync(
      config,
      JSON.stringify({
        name: `test-${process.pid}-library`,
        image: pinnedImage,
        runsFolder: join(runnerRoot, "runs"),
        credentialsFolder: (() => {
          const path = process.env.QUATILO_SYNTHETIC_CREDENTIALS ?? "";
          if (
            !process.env.QUATILO_SYNTHETIC_SCOPE ||
            !path.startsWith(
              join(repository, ".runner-test", "synthetic-run-"),
            ) ||
            !["openrouter", "opencode-go"].every(
              (name) =>
                readFileSync(join(path, name), "utf8") ===
                "synthetic-not-a-key\n",
            )
          )
            throw new Error("isolated synthetic test credentials are required");
          return path;
        })(),
        memoryMiB: 1024,
        cpus: 1,
        processLimit: 256,
        unreachableGraceSeconds: 60,
        code: {
          tokenFile,
          cacheFolder: join(runnerRoot, "cache"),
          apiUrl: standIn.url,
        },
      }),
    );
    const runner = Bun.spawn(
      [
        "bun",
        resolve(import.meta.dir, "../../../runner/src/main.ts"),
        "serve",
        "--config",
        config,
        "--workspace",
        runnerWorkspace,
      ],
      {
        env: env("components"),
        stdout: "ignore",
        stderr: "pipe",
      },
    );
    const errors = new Response(runner.stderr).text();
    try {
      const ended = await waitFor(
        async () => {
          if (runner.exitCode !== null)
            throw new Error(`Runner exited: ${await errors}`);
          const facts = await allFacts(postgresFactStore(inspect));
          return facts.find(
            (fact) =>
              fact.type === "run.attempt-ended" &&
              fact.causedBy === queued[0]?.id,
          );
        },
        (fact) => fact !== undefined,
        30_000,
      );
      const result = (
        ended?.payload as {
          result?: {
            outcome: string;
            output: { files: { path: string; hash: string }[] };
          };
        }
      )?.result;
      expect(result?.outcome).toBe("succeeded");
      const proof = result?.output.files.find(
        (file) => file.path === "library-hash.txt",
      );
      expect(proof).toBeDefined();
      const [stored] = await inspect<{ bytes: Uint8Array }[]>`
        select bytes from quatilo.contents where hash = ${proof?.hash ?? ""}`;
      expect(new TextDecoder().decode(stored?.bytes).trim()).toBe(
        createHash("sha256").update(bytes).digest("hex"),
      );
      expect(new TextDecoder().decode(stored?.bytes).trim()).not.toBe(
        createHash("sha256").update(replacement).digest("hex"),
      );
    } finally {
      runner.kill("SIGTERM");
      await runner.exited;
      const log = await errors;
      if (runner.exitCode !== 0) console.error(log);
      rmSync(runnerRoot, { recursive: true, force: true });
    }
    await playUntilEnded(artifact, [
      () => ({
        outcome: { outcome: "needs", need: "input", reason: "proof complete" },
      }),
    ]);
  }, 150_000);

  test("execution receives the approved binary even after it is disregarded", async () => {
    const started = await api("POST", "/flow-runs", { flow: "change" });
    const artifact = started.body.artifact as string;
    const flowRun = started.body.flowRun as string;
    const bytes = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, 0, 255]);
    const form = new FormData();
    form.set("name", "reference.png");
    form.set("operationId", crypto.randomUUID());
    form.set("file", new File([bytes], "reference.png", { type: "image/png" }));
    const response = await fetch(`${studioUrl}/artifacts/${artifact}/files`, {
      method: "POST",
      headers: { authorization: `Bearer ${bearer}` },
      body: form,
    });
    expect(response.status).toBe(201);
    const attached = (await response.json()) as {
      id: string;
      selectionRevision: number;
    };
    for (const step of ["spec", "plan"]) {
      const reacted = await api(
        "POST",
        `/flow-runs/${flowRun}/steps/${step}/reactions`,
        {
          version: 1,
          reaction: "approve",
          selectionRevision: attached.selectionRevision,
        },
      );
      expect(reacted.body).toEqual({ state: "finished" });
    }
    const changed = await api(
      "PUT",
      `/artifacts/${artifact}/files/${attached.id}/consideration`,
      {
        considered: false,
        operationId: crypto.randomUUID(),
      },
    );
    expect(changed.status).toBe(200);
    let approvedHash = "";
    const finishedFacts = await playUntilEnded(artifact, [
      (claimed) => {
        const versions = (
          claimed.payload as unknown as {
            versions: { files: { path: string; hash: string }[] }[];
          }
        ).versions;
        const files = versions.flatMap((version) => version.files);
        const reference = files.find(
          (file) => file.path === `library/${attached.id}/reference.png`,
        );
        expect(reference).toBeDefined();
        approvedHash = reference?.hash ?? "";
        return done({
          api: { "api.txt": "library\n" },
          web: { "web.txt": "library\n" },
        })();
      },
      done(),
    ]);
    expect(finishedFacts.at(-1)?.type).toBe("execution-run.finished");
    const [stored] = await inspect<
      { bytes: Uint8Array }[]
    >`select bytes from quatilo.contents where hash = ${approvedHash}`;
    expect(new Uint8Array(stored?.bytes ?? [])).toEqual(bytes);
  }, 60_000);

  test("implement, a failing validation that goes back, implement again, validate, then api and web merge", async () => {
    const artifact = await approvedChange();
    const facts = await playUntilEnded(artifact, [
      done({ api: { "api.txt": "v1\n" }, web: { "web.txt": "v1\n" } }),
      failed("the api test fails"),
      (claimed) => {
        expect(claimed.payload.input.sentBack).toMatchObject({
          from: "validate",
          reason: "the api test fails",
          returns: 1,
          max: 3,
        });
        return done({ api: { "api.txt": "v2\n" } })();
      },
      done(),
    ]);
    expect(facts.map((f) => f.type)).toEqual([
      "execution-run.started",
      "execution-step.started",
      "execution-step.ended",
      "execution-step.started",
      "execution-step.ended",
      "execution-step.sent-back",
      "execution-step.started",
      "execution-step.ended",
      "execution-step.started",
      "execution-step.ended",
      "execution-step.started",
      "pull-request.merged",
      "pull-request.merged",
      "execution-step.ended",
      "execution-run.finished",
    ]);
    const merged = facts
      .filter((f) => f.type === "pull-request.merged")
      .map((f) => f.payload.service);
    expect(merged).toEqual(["api", "web"]);
    expect(fileOnMain(0, "api.txt")).toBe("v2");
    expect(fileOnMain(1, "web.txt")).toBe("v1");
    expect(facts.at(-1)?.payload.merged).toEqual(["api", "web"]);
    const work = await inspect<
      { payload: { code: unknown; session: unknown } }[]
    >`
      select payload from quatilo.work_items where artifact = ${artifact} order by seq`;
    expect(work).toHaveLength(4);
    expect(work[0]?.payload.session).toMatchObject({
      model: "synthetic/main",
      thinking: "high",
      fallback: { model: "synthetic/go", thinking: "low" },
    });
    expect(work[1]?.payload.session).toMatchObject({
      model: "openrouter/vendor/model-b",
      fallback: { model: "synthetic/go", thinking: "low" },
    });
    expect(work[0]?.payload.code).toEqual({
      branch: `quatilo/${artifact}`,
      prepare: "continue",
      pullRequest: {
        title: expect.any(String),
        links: expect.stringContaining(`- Artifact: `),
        footer: expect.stringMatching(
          /^Quatilo execution run [0-9a-f-]{36}, step implement, attempt 1$/,
        ),
      },
    });
    expect(JSON.stringify({ work, facts, log: orchestratorLog })).not.toContain(
      token,
    );
  }, 60_000);
});

describe("pull requests merged or closed outside Quatilo (specs/112-merged-outside)", () => {
  test.each(["merged", "closed"] as const)(
    "a pull request %s on the code host after its run finished is recorded, shown in the activity, and decides whether Reopen stays",
    async (end) => {
      const { artifact, flowRun } = await approvedFlow("ship");
      const facts = await playUntilEnded(
        artifact,
        [done({ api: { "api.txt": `shipped ${end}\n` } }), done()],
        undefined,
        true,
      );
      expect(facts.map((f) => f.type)).toContain("execution-run.finished");
      expect(facts.map((f) => f.type)).not.toContain("pull-request.merged");
      const started = facts.find((f) => f.type === "execution-run.started");
      const pull = control
        .pulls()
        .find(
          (p) =>
            p.branch === started?.payload.branch &&
            p.repository === services[0]?.url,
        );
      if (pull === undefined) throw new Error("no pull request was opened");
      const before = await api("GET", `/flow-runs/${flowRun}/steps/plan`);
      expect(before.body.reopen).toEqual({ canReopen: true });
      if (end === "merged")
        control.mergeOutside(pull.repository, pull.number, {
          by: "rosa",
          at: "2026-12-17T10:00:00Z",
          commit: mergeInFixture(pull),
        });
      else
        control.closeOutside(pull.repository, pull.number, {
          by: "tomas",
          at: "2026-12-17T11:00:00Z",
        });
      const type =
        end === "merged"
          ? "pull-request.merged"
          : "pull-request.closed-outside";
      const recorded = await waitFor(
        () => runFacts(artifact),
        (all) => all.some((f) => f.type === type),
      );
      const fact = recorded.find((f) => f.type === type);
      expect(fact?.payload).toMatchObject({
        service: "api",
        repository: pull.repository,
        number: pull.number,
        ...(end === "merged"
          ? { outside: { by: "rosa", at: "2026-12-17T10:00:00Z" } }
          : { by: "tomas", at: "2026-12-17T11:00:00Z" }),
      });
      const events = await waitFor(
        () => api("GET", `/artifacts/${artifact}/events`),
        (read) =>
          ((read.body.events ?? []) as { type: string }[]).some(
            (e) => e.type === type,
          ),
      );
      expect(
        ((events.body.events ?? []) as Record<string, unknown>[]).find(
          (e) => e.type === type,
        ),
      ).toMatchObject(
        end === "merged"
          ? { number: pull.number, outside: { by: "rosa" } }
          : { number: pull.number, by: "tomas" },
      );
      const after = await api("GET", `/flow-runs/${flowRun}/steps/plan`);
      expect(after.body.reopen).toEqual(
        end === "merged"
          ? {
              canReopen: false,
              reason: expect.objectContaining({ code: "artifact-frozen" }),
            }
          : { canReopen: true },
      );
      await Bun.sleep(500);
      expect(
        (await runFacts(artifact)).filter((f) => f.type === type),
      ).toHaveLength(1);
    },
    60_000,
  );
});

describe("running an execution again (specs/036-rerun-execution)", () => {
  test("a cancelled run runs again from scratch as a new run with the same inputs; the earlier run stays, and a request while it goes is refused", async () => {
    const artifact = await approvedChange();
    await playUntilEnded(artifact, [
      () => ({
        outcome: { outcome: "needs", need: "input", reason: "which page?" },
      }),
    ]);
    type Seen = { id: string; state: string; restart: { canRestart: boolean } };
    const runsSeen = async () =>
      ((await api("GET", `/artifacts/${artifact}`)).body.executionRuns ??
        []) as Seen[];
    const [earlier] = await waitFor(runsSeen, (runs) =>
      runs.some((r) => r.state === "cancelled"),
    );
    if (earlier === undefined) throw new Error("no execution run seen");
    expect(earlier.restart).toEqual({ canRestart: true });
    const stored = async (id: string) =>
      (
        (await inspect<{ document: unknown }[]>`select document
          from quatilo.execution_runs where id = ${id}`) as {
          document: unknown;
        }[]
      )[0]?.document;
    const before = await stored(earlier.id);
    await waitUntilRead(artifact);
    const factsBefore = await runFacts(artifact);
    const workBefore =
      await inspect`select * from quatilo.work_items where artifact = ${artifact} order by seq`;
    const store = postgresFactStore(inspect);
    const allBefore = await store.transaction(async (tx) => ({
      commit: false,
      result: await store.ofArtifact(tx, artifact),
    }));
    const refused = await api(
      "POST",
      `/artifacts/${artifact}/execution-runs/${earlier.id}/restart`,
      { mode: "from-scratch", note: "Not authorized." },
      outsiderBearer,
    );
    expect(refused.status).toBe(403);
    expect(refused.body).toMatchObject({ error: { code: "role-required" } });
    expect(await stored(earlier.id)).toEqual(before);
    expect(await runFacts(artifact)).toEqual(factsBefore);
    expect(
      await store.transaction(async (tx) => ({
        commit: false,
        result: await store.ofArtifact(tx, artifact),
      })),
    ).toEqual(allBefore);
    expect(
      await inspect`select * from quatilo.work_items where artifact = ${artifact} order by seq`,
    ).toEqual(workBefore);
    const asked = await api(
      "POST",
      `/artifacts/${artifact}/execution-runs/${earlier.id}/restart`,
      { mode: "from-scratch", note: "Use the v2 page." },
    );
    expect(asked.status).toBe(202);
    const started = await waitFor(
      () => runFacts(artifact),
      (facts) =>
        facts.filter((f) => f.type === "execution-run.started").length === 2,
    );
    const again = started.filter((f) => f.type === "execution-run.started")[1];
    expect(again?.payload.executionRun).not.toBe(earlier.id);
    expect(again?.payload.cause).toEqual({
      kind: "restart",
      executionRun: earlier.id,
      by: "bea",
    });
    expect(await stored(earlier.id)).toEqual(before);
    const going = await waitFor(runsSeen, (runs) =>
      runs.some((r) => r.state === "going"),
    );
    expect(
      (
        await api(
          "POST",
          `/artifacts/${artifact}/execution-runs/${earlier.id}/restart`,
          { mode: "from-scratch" },
        )
      ).status,
    ).toBe(409);
    expect(going.find((r) => r.id === earlier.id)?.state).toBe("cancelled");
    const prepared: string[] = [];
    await waitFor(
      async () => {
        await player.playOnce((claimed) => {
          expect(claimed.artifact).toBe(artifact);
          prepared.push(claimed.payload.code.prepare);
          expect(claimed.payload.input).toMatchObject({
            step: "implement",
            notes: [{ by: "bea", note: "Use the v2 page." }],
          });
          return {
            outcome: { outcome: "needs", need: "input", reason: "again" },
          };
        });
        return runFacts(artifact);
      },
      (facts) =>
        facts.filter((f) => f.type === "execution-run.cancelled").length === 2,
    );
    expect(prepared).toEqual(["from-scratch"]);
  }, 60_000);

  test("a finished run can be restarted from scratch with its note in the queued input", async () => {
    const artifact = await approvedChange();
    await playUntilEnded(artifact, [
      done({ api: { "finished-rerun.txt": "first\n" } }),
      done(),
    ]);
    type Seen = { id: string; state: string; restart: { canRestart: boolean } };
    const runsSeen = async () =>
      ((await api("GET", `/artifacts/${artifact}`)).body.executionRuns ??
        []) as Seen[];
    const earlier = (
      await waitFor(runsSeen, (runs) =>
        runs.some((run) => run.state === "finished"),
      )
    ).find((run) => run.state === "finished");
    if (!earlier) throw new Error("no finished execution run seen");
    expect(earlier.restart).toEqual({ canRestart: true });
    const stored = async () =>
      (
        await inspect<{ document: unknown }[]>`
        select document from quatilo.execution_runs where id = ${earlier.id}`
      )[0]?.document;
    const before = await stored();
    expect(
      (
        await api(
          "POST",
          `/artifacts/${artifact}/execution-runs/${earlier.id}/restart`,
          { mode: "from-scratch", note: "Recheck the finished change." },
        )
      ).status,
    ).toBe(202);
    const facts = await waitFor(
      () => runFacts(artifact),
      (items) =>
        items.filter((item) => item.type === "execution-run.started").length ===
        2,
    );
    const started = facts.filter(
      (item) => item.type === "execution-run.started",
    );
    expect(started[1]?.payload.executionRun).not.toBe(earlier.id);
    expect(started[1]?.payload.cause).toEqual({
      kind: "restart",
      executionRun: earlier.id,
      by: "bea",
    });
    const queued = await waitFor(
      () => inspect<{ payload: { code: unknown; input: unknown } }[]>`
        select payload from quatilo.work_items where artifact = ${artifact} order by seq`,
      (items) => items.length === 3,
    );
    expect(queued[2]?.payload).toMatchObject({
      code: { prepare: "from-scratch" },
      input: {
        step: "implement",
        notes: [{ by: "bea", note: "Recheck the finished change." }],
      },
    });
    expect(await stored()).toEqual(before);
    await waitFor(
      async () => {
        await player.playOnce((claimed) => {
          expect(claimed.artifact).toBe(artifact);
          return {
            outcome: {
              outcome: "needs",
              need: "input",
              reason: "proof complete",
            },
          };
        });
        return runFacts(artifact);
      },
      (items) => items.some((item) => item.type === "execution-run.cancelled"),
    );
  }, 60_000);
});

test.each(["partial-merge", "merge-unknown"] as const)(
  "Pilot resolution: an engineer releases a run stopped for %s",
  async (kind) => {
    const artifact = await approvedChange();
    const before = control.merges().length;
    const web = "https://github.com/example/web.git";
    const filename = `${kind}.txt`;
    let stopped: RunFact[];
    try {
      stopped = await playUntilEnded(artifact, [
        done({ api: { [filename]: "api\n" }, web: { [filename]: "web\n" } }),
        () => {
          if (kind === "partial-merge") {
            control.refuseMergesIn(web, "merge blocked for manual repair");
          } else {
            control.onMerge((pull) => {
              const commit = mergeInFixture(pull);
              control.loseNextMerge();
              control.setDown(true);
              return commit;
            });
          }
          return done()();
        },
      ]);
    } finally {
      control.refuseMergesIn(web, null);
      control.onMerge(mergeInFixture);
      control.setDown(false);
    }
    const stop = stopped.at(-1);
    expect(stop).toMatchObject({
      type: "execution-run.stopped",
      payload: { kind, merged: kind === "partial-merge" ? ["api"] : [] },
    });
    const run = stop?.payload.executionRun;
    const reason = stop?.payload.reason;
    expect(typeof run).toBe("string");
    expect(reason).toEqual(
      expect.stringContaining(
        kind === "partial-merge" ? "code host refused" : "unknown outcome",
      ),
    );
    expect(
      control
        .merges()
        .slice(before)
        .map((merge) => merge.repository),
    ).toEqual(["https://github.com/example/api.git"]);

    const detail = `/artifacts/${artifact}`;
    const resolveRun = `${detail}/execution-runs/${run}/resolve`;
    const list = async (token: string) => {
      const response = await api(
        "GET",
        "/v1/artifacts?executionStopped=true&needsMe=true",
        undefined,
        token,
      );
      expect(response.status).toBe(200);
      return (response.body.artifacts as { id: string }[]).find(
        (entry) => entry.id === artifact,
      );
    };
    expect(await waitFor(() => list(bearer), Boolean)).toMatchObject({
      stoppedExecutions: [{ executionRun: run, kind, reason }],
    });
    expect(await list(outsiderBearer)).toBeUndefined();
    expect((await api("GET", detail)).body.executionRuns).toMatchObject([
      { id: run, state: "stopped", kind, reason, canResolve: true },
    ]);
    expect((await api("POST", `${detail}/archive`)).status).toBe(409);
    const requestsBeforeResolution = standIn.requests().length;
    const note = "Checked the local pull requests; close this run.";
    const denied = await api("POST", resolveRun, { note }, outsiderBearer);
    expect(denied.status).toBe(403);
    expect(denied.body).toMatchObject({ error: { code: "role-required" } });
    expect((await api("POST", resolveRun, { note })).status).toBe(202);

    const facts = await waitFor(
      () => storedFacts(artifact),
      (items) => items.some(({ type }) => type === "execution-run.resolved"),
    );
    const requests = facts.filter(
      ({ type }) => type === "execution-run.resolution-requested",
    );
    expect(requests).toMatchObject([
      {
        producer: "studio",
        actor: { kind: "person", id: "bea" },
        payload: { executionRun: run, note },
      },
    ]);
    expect(
      facts.filter(({ type }) => type === "execution-run.resolved"),
    ).toMatchObject([
      {
        producer: "orchestrator",
        causedBy: requests[0]?.id,
        payload: { executionRun: run, request: requests[0]?.id },
      },
    ]);
    await waitFor(
      () => list(bearer),
      (entry) => entry === undefined,
    );
    expect((await api("GET", detail)).body.executionRuns).toMatchObject([
      {
        id: run,
        state: "resolved",
        canResolve: false,
        restart: { canRestart: true },
      },
    ]);
    expect((await api("POST", `${detail}/archive`)).status).toBe(204);
    expect(
      standIn
        .requests()
        .slice(requestsBeforeResolution)
        .some(
          ({ method, path }) => method === "PUT" && path.endsWith("/merge"),
        ),
    ).toBe(false);
  },
  60_000,
);

describe("the failure paths (SC-002)", () => {
  test("a session that needs a decision cancels the run", async () => {
    const artifact = await approvedChange();
    const facts = await playUntilEnded(artifact, [
      () => ({
        outcome: {
          outcome: "needs",
          need: "decision",
          reason: "which currency?",
        },
      }),
    ]);
    expect(facts.at(-1)).toEqual({
      type: "execution-run.cancelled",
      payload: expect.objectContaining({
        kind: "needs",
        need: "decision",
        reason: "which currency?",
      }),
    });
  }, 60_000);

  test("validation failing past its limit cancels the run with the last failure", async () => {
    const artifact = await approvedChange();
    const plays = Array.from({ length: 4 }, (_, i) => [
      done({ api: { "api.txt": `try ${i}\n` } }),
      failed(`still failing ${i}`),
    ]).flat();
    const facts = await playUntilEnded(artifact, plays);
    expect(
      facts.filter((f) => f.type === "execution-step.sent-back"),
    ).toHaveLength(3);
    expect(facts.at(-1)?.payload).toMatchObject({ kind: "limit" });
    expect(String(facts.at(-1)?.payload.reason)).toContain("still failing 3");
  }, 60_000);

  test("a conflict at the merge goes back with the base brought in, then merges", async () => {
    const artifact = await approvedChange();
    const branch = `quatilo/${artifact}`;
    const facts = await playUntilEnded(artifact, [
      done({ web: { "shared.txt": "from the branch\n" } }),
      () => {
        commitOnMain(services[1]?.bare as string, {
          "shared.txt": "from main\n",
        });
        const pull = control
          .pulls()
          .find((p) => p.branch === branch && p.state === "open");
        if (pull === undefined) throw new Error("no pull request");
        control.patch(pull.repository, pull.number, { mergeable: false });
        return { outcome: { outcome: "done" } };
      },
      (claimed) => {
        expect(claimed.payload.code.prepare).toBe("update");
        return done()();
      },
      done(),
    ]);
    const back = facts.find((f) => f.type === "execution-step.sent-back");
    expect(back?.payload).toMatchObject({ from: "merge", to: "implement" });
    expect(String(back?.payload.reason)).toContain(
      "has a conflict with its base branch",
    );
    expect(facts.at(-1)?.type).toBe("execution-run.finished");
    expect(fileOnMain(1, "shared.txt")).toBe("from the branch");
  }, 60_000);

  test("a lost merge answer is checked before anything else, and api merges once", async () => {
    const artifact = await approvedChange();
    const before = control.merges().length;
    const facts = await playUntilEnded(artifact, [
      done({ api: { "lost.txt": "1\n" }, web: { "lost.txt": "1\n" } }),
      () => {
        control.loseNextMerge();
        return { outcome: { outcome: "done" } };
      },
    ]);
    expect(facts.at(-1)?.type).toBe("execution-run.finished");
    expect(control.merges().length - before).toBe(2);
    expect(orchestratorLog).toContain("has an unknown outcome");
  }, 60_000);

  test("a stale approval is refused: the run is cancelled and nothing is enqueued (CI-001)", async () => {
    const artifact = crypto.randomUUID();
    const events = studioFlowFacts({
      artifact,
      flowRun: crypto.randomUUID(),
      flow: "change",
      steps: [{ step: "spec" }, { step: "plan", versions: 2, finished: 1 }],
      from: 4000,
    }).map((e) => ({
      ...e,
      id: crypto.randomUUID(),
      time: new Date().toISOString(),
    }));
    await studioPool.begin(async (tx) => {
      await tx`insert into quatilo.artifacts (id, created_by, created_at)
        values (${artifact}, 'ana', now())`;
      const written = await writeFacts(
        postgresFactStore(studioPool),
        tx,
        events,
      );
      if (isFactWriteRefused(written))
        throw new Error(JSON.stringify(written.refusal));
    });
    const facts = await waitFor(
      () => runFacts(artifact),
      (f) => f.some((x) => x.type === "execution-run.cancelled"),
    );
    expect(facts.at(-1)?.payload).toMatchObject({ kind: "approval" });
    expect(String(facts.at(-1)?.payload.reason)).toContain("stale");
    const work =
      await inspect`select id from quatilo.work_items where artifact = ${artifact}`;
    expect(work).toHaveLength(0);
  }, 60_000);
});

test.each(["healthy", "breach", "missing"] as const)(
  "managed launch simulation: %s",
  async (scenario) => {
    writeFileSync(readingsPath, "healthy");
    const area = `simulation-${scenario}`;
    const artifact = await approveRollout(
      area,
      { minimumWindowMinutes: 10, checkEveryMinutes: 2 },
      area,
    );
    await playUntilEnded(
      artifact,
      [done({ api: { [`${area}.txt`]: `${area}\n` } }), done()],
      ["launch.admission-requested"],
    );
    const observing = await waitFor(
      () => launchOf(artifact),
      (run) => run?.stage === "observing",
    );
    if (!observing)
      throw new Error("the managed launch did not expose treatment");
    const at = (minute: number) =>
      new Date(Date.parse(observing.exposedAt) + minute * 60_000).toISOString();
    expect(observing).toMatchObject({
      nextCheckAt: at(2),
      windowEnd: at(10),
      effects: [
        { effect: "configure", outcome: "confirmed" },
        { effect: "target", outcome: "confirmed" },
      ],
    });
    writeFileSync(readingsPath, scenario);
    const checks = scenario === "healthy" ? [2, 4, 6, 8, 10] : [2];
    for (const minute of checks) {
      writeFileSync(clockPath, at(minute));
      await waitFor(
        () => runFacts(artifact),
        (facts) =>
          facts.some(
            ({ type, payload }) =>
              type === "launch.protection-checked" &&
              payload.windowEnd === at(minute),
          ),
      );
    }
    if (scenario === "healthy") {
      const ready = await waitFor(
        () => launchOf(artifact),
        (run) => run?.stage === "awaiting-comparison",
      );
      if (!ready?.pending)
        throw new Error("the comparison did not request a decision");
      expect(ready.comparison).toMatchObject({
        status: "ready",
        metric: "orders",
        windowStart: at(0),
        windowEnd: at(10),
        criteria: "Compare orders.",
        difference: 3,
        groups: [
          { variant: "control", value: 0, sampleCount: 100 },
          { variant: "treatment", value: 3, sampleCount: 100 },
        ],
      });
      const path = `/artifacts/${artifact}/launches/${ready.launch}/decisions`;
      const promotion = {
        request: ready.pending.id,
        action: "promote",
        note: "The treatment meets the approved criteria.",
      };
      expect((await api("POST", path, promotion, outsiderBearer)).status).toBe(
        403,
      );
      expect((await api("POST", path, promotion)).status).toBe(202);
      const promoted = await waitFor(
        () => launchOf(artifact),
        (run) => run?.stage === "promoted",
      );
      expect(promoted?.effects).toContainEqual({
        effect: "promote",
        outcome: "confirmed",
      });
      expect(promoted?.effects).toContainEqual({
        effect: "end",
        outcome: "confirmed",
      });
    } else if (scenario === "breach") {
      await waitFor(
        () => launchOf(artifact),
        (run) =>
          run?.effects.some(
            ({ effect, outcome }) =>
              effect === "disable" && outcome === "unknown",
          ) ?? false,
      );
      writeFileSync(clockPath, at(3));
      const protectedLaunch = await waitFor(
        () => launchOf(artifact),
        (run) =>
          run?.stage === "protected" &&
          run.effects.some(
            ({ effect, outcome }) =>
              effect === "alert" && outcome === "confirmed",
          ),
      );
      expect(protectedLaunch?.effects).toContainEqual({
        effect: "disable",
        outcome: "confirmed",
      });
      expect(protectedLaunch?.effects).toContainEqual({
        effect: "end",
        outcome: "confirmed",
      });
    } else {
      const held = await waitFor(
        () => launchOf(artifact),
        (run) => run?.stage === "held",
      );
      expect(held).toMatchObject({
        comparison: null,
        pending: { actions: ["recheck", "disable"] },
        effects: observing.effects,
      });
    }
    const effects = readFileSync(journalPath, "utf8")
      .trim()
      .split("\n")
      .map(
        (line) =>
          JSON.parse(line) as {
            data: { operationId: string; percentage?: number };
          },
      )
      .filter(({ data }) =>
        data.operationId.startsWith(`${observing.launch}:`),
      );
    expect(
      effects.find(
        ({ data }) => data.operationId === `${observing.launch}:promote`,
      )?.data,
    ).toEqual(
      scenario === "healthy"
        ? expect.objectContaining({ percentage: 100 })
        : undefined,
    );
    expect(
      effects.find(
        ({ data }) => data.operationId === `${observing.launch}:disable`,
      )?.data,
    ).toEqual(
      scenario === "breach"
        ? expect.objectContaining({ percentage: 0 })
        : undefined,
    );
    const facts = (await storedFacts(artifact)).filter(({ type }) =>
      String(type).startsWith("launch."),
    );
    expect(
      facts.filter(({ type }) => type === "launch.admission-requested"),
    ).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({
          approved: expect.objectContaining({
            flow: "rollout",
            step: "spec",
            version: 1,
          }),
        }),
      }),
    ]);
    expect(
      facts
        .filter(({ type }) => type === "launch.protection-checked")
        .map(({ payload }) => (payload as RunFact["payload"]).windowEnd),
    ).toEqual(checks.map(at));
    expect(
      facts.some(({ type }) => type === "launch.comparison-recorded"),
    ).toBe(scenario === "healthy");
    if (process.env.QUATILO_PRINT_LAUNCH_FACTS === "1") {
      console.log(
        `\n${scenario}: ${await launchOf(artifact).then((run) => run?.stage)} (simulated approvals and provider evidence)`,
      );
      for (const fact of facts) console.log(JSON.stringify(fact));
    }
  },
  60_000,
);

import { afterAll, beforeAll, expect, test } from "bun:test";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import { artifactFacts } from "../../../../scripts/integration/fact-log.ts";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { isApiRefusal } from "../../src/domain/api.ts";
import { password } from "../../src/testing/workspace.ts";
import { startStudio } from "./studio.ts";

let studio: Awaited<ReturnType<typeof startStudio>>;
let sql: ReturnType<typeof postgres>;
let api: ReturnType<typeof createHttpStudioApi>;
let ana: string;
let bea: string;

beforeAll(async () => {
  studio = await startStudio();
  sql = postgres(databaseUrl(), { max: 1 });
  api = createHttpStudioApi(studio.base);
  const a = await api.signIn("ana", password);
  const b = await api.signIn("bea", password);
  if (isApiRefusal(a) || isApiRefusal(b)) throw new Error("sign in failed");
  ana = a.token;
  bea = b.token;
}, 30_000);

afterAll(async () => {
  await sql?.end();
  await studio?.stop();
});

test("real catalog, flow, artifact and step responses expose client fields", async () => {
  const catalog = await api.catalog(ana);
  if (isApiRefusal(catalog)) throw new Error(catalog.message);
  expect(catalog.components.text).toMatchObject({
    description: "One line of text.",
    value: "value",
    props: { label: { type: "string", required: true } },
  });
  const flows = await api.flows(ana);
  if (isApiRefusal(flows)) throw new Error(flows.message);
  expect(flows.flows.find((flow) => flow.id === "form")).toMatchObject({
    name: "Form",
    version: 1,
    requires: [],
    steps: [
      {
        id: "ask",
        name: "Ask",
        fields: [
          {
            name: "topic",
            component: "textarea",
            props: { label: "Topic" },
            readOnly: false,
            required: true,
          },
          expect.any(Object),
        ],
        rule: { minPeople: 1, roles: [] },
      },
      expect.any(Object),
    ],
  });
  const started = await api.startFlowRun(ana, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  expect(typeof started.artifact).toBe("string");
  expect(typeof started.flowRun).toBe("string");
  const list = await api.artifacts(ana);
  if (isApiRefusal(list)) throw new Error(list.message);
  expect(list.map((item) => item.id)).toContain(started.artifact);
  expect(list.find((item) => item.id === started.artifact)).toMatchObject({
    id: started.artifact,
    createdBy: "ana",
    createdAt: expect.any(String),
    flows: [{ id: "form", name: "Form", finished: false }],
    flowRuns: [
      {
        id: started.flowRun,
        ordinal: 1,
        state: "running",
        startedBy: "ana",
        startedAt: expect.any(String),
        finishedAt: null,
        flow: { id: "form", name: "Form", version: 1 },
      },
    ],
  });
  const artifact = await api.artifact(ana, started.artifact);
  if (isApiRefusal(artifact)) throw new Error(artifact.message);
  expect(artifact.id).toBe(started.artifact);
  expect(artifact.executionRuns).toEqual([]);
  expect(artifact.startable?.find((flow) => flow.id === "form")).toMatchObject({
    canStart: false,
    reason: { code: "flow-run-going" },
  });
  const step = await api.step(ana, started.flowRun, "ask");
  if (isApiRefusal(step)) throw new Error(step.message);
  expect(step).toMatchObject({
    artifact: started.artifact,
    flowRun: started.flowRun,
    step: { id: "ask", name: "Ask", state: "open" },
    current: { number: 1, fields: expect.any(Array), files: [] },
    rule: { minPeople: 1, roles: [], met: false },
    history: expect.any(Array),
    actions: ["save-input", "comment"],
  });
});

test("version files are authenticated and read the requested version and exact path without exposing hashes", async () => {
  const started = await api.startFlowRun(ana, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  const first = new TextEncoder().encode("first spec");
  const second = new TextEncoder().encode("second spec");
  const hash = (bytes: Uint8Array) =>
    `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
  await sql`insert into quatilo.contents (hash, bytes, size) values (${hash(first)}, ${first}, ${first.length}), (${hash(second)}, ${second}, ${second.length}) on conflict do nothing`;
  await sql`insert into quatilo.versions (flow_run, step_index, number, recorded_at) values (${started.flowRun}, 0, 2, now())`;
  await sql`insert into quatilo.version_files (flow_run, step_index, number, path, hash, size) values (${started.flowRun}, 0, 1, 'spec.md', ${hash(first)}, ${first.length}), (${started.flowRun}, 0, 2, 'spec.md', ${hash(second)}, ${second.length})`;
  expect(await api.versionFile(ana, started.flowRun, "ask", 1, "spec.md")).toBe(
    "first spec",
  );
  expect(await api.versionFile(ana, started.flowRun, "ask", 2, "spec.md")).toBe(
    "second spec",
  );
  const missing = await api.versionFile(
    ana,
    started.flowRun,
    "ask",
    1,
    "rollout.json",
  );
  expect(isApiRefusal(missing) && missing.code).toBe("not-found");
  const denied = await api.versionFile(
    "wrong",
    started.flowRun,
    "ask",
    1,
    "spec.md",
  );
  expect(isApiRefusal(denied) && denied.code).toBe("unauthenticated");
  const view = await api.step(ana, started.flowRun, "ask");
  expect(JSON.stringify(view)).not.toContain(hash(first));
  expect(JSON.stringify(view)).not.toContain(hash(second));
});

test("retry sends the real server a failed round and returns its writing state", async () => {
  const started = await api.startFlowRun(ana, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  const round = crypto.randomUUID();
  await sql`
    insert into quatilo.rounds (id, flow_run, step_index, kind, state, attempts_used, created_at)
    values (${round}, ${started.flowRun}, 0, 'revision', 'failed', 3, now())`;
  await sql`
    update quatilo.steps set state = 'failed', current_round = ${round}
    where flow_run = ${started.flowRun} and step_index = 0`;
  const result = await api.retry(ana, started.flowRun, "ask");
  expect(result).toEqual({ state: "writing" });
  const step = await api.step(ana, started.flowRun, "ask");
  if (isApiRefusal(step)) throw new Error(step.message);
  expect(step.step.state).toBe("writing");
});

test("restart sends a null note and Studio records the request", async () => {
  const started = await api.startFlowRun(bea, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  const run = crypto.randomUUID();
  const base = {
    artifact: started.artifact,
    executionRun: run,
    time: "2026-12-12T10:00:00.000Z",
  };
  const start = {
    ...base,
    position: "9000000001",
    type: "execution-run.started",
    execution: { id: "implement", name: "Implement", version: 1 },
  };
  const end = {
    ...base,
    position: "9000000002",
    type: "execution-run.cancelled",
    kind: "failed",
  };
  await sql`
    insert into quatilo.artifact_events (position, artifact, event)
    values (9000000001, ${started.artifact}, ${sql.json(start)}),
           (9000000002, ${started.artifact}, ${sql.json(end)})`;
  let requestBody: unknown;
  const recordingApi = createHttpStudioApi(studio.base, (url, init) => {
    requestBody = JSON.parse(String(init?.body));
    return fetch(url, init);
  });
  const result = await recordingApi.restartExecutionRun(
    bea,
    started.artifact,
    run,
    "from-scratch",
    null,
  );
  expect(requestBody).toEqual({ mode: "from-scratch", note: null });
  expect(result).toEqual({ executionRun: run, mode: "from-scratch" });
  const rows = (await artifactFacts(sql, started.artifact)).filter(
    (fact) => fact.type === "execution-run.restart-requested",
  );
  expect(rows.at(-1)?.payload).toMatchObject({
    executionRun: run,
    mode: "from-scratch",
    note: null,
  });
});

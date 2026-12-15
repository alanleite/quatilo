import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { postgresFactStore } from "@quatilo/fact-log";
import postgres, { type Sql } from "postgres";
import { waitFor } from "./studio-process.ts";

const repository = resolve(import.meta.dir, "../../../..");
const cli = join(repository, "apps/cli/src/main.ts");
const workspace = join(repository, ".studio-test", `workspace-${process.pid}`);
const image =
  "ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a";
const data = join(repository, ".studio-test", `e2e-${process.pid}`);
const suite = "studio e2e";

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

function credentials(): string {
  const path = process.env.QUATILO_SYNTHETIC_CREDENTIALS ?? "";
  if (
    !process.env.QUATILO_SYNTHETIC_SCOPE ||
    !path.startsWith(join(repository, ".runner-test", "synthetic-run-")) ||
    !["openrouter", "opencode-go"].every(
      (p) =>
        existsSync(join(path, p)) &&
        readFileSync(join(path, p), "utf8") === "synthetic-not-a-key\n",
    )
  )
    throw new Error("isolated synthetic test credentials are required");
  return path;
}

let up: ReturnType<typeof Bun.spawn> | null = null;
let base = "";
let web = "";
let db: Sql | null = null;
let container = "";
let upCommand: string[] = [];
const tokens = new Map<string, string>();
const answers: string[] = [];

type Body = Record<string, unknown> & { error?: { code: string } };

async function call(
  method: string,
  path: string,
  person: string | null,
  body?: unknown,
) {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      ...(person === null
        ? {}
        : { authorization: `Bearer ${tokens.get(person)}` }),
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  answers.push(text);
  return {
    status: response.status,
    body: (text === "" ? {} : JSON.parse(text)) as Body,
  };
}

beforeAll(async () => {
  if (spawnSync("docker", ["info"]).status !== 0)
    throw new Error("Docker does not answer");
  if (spawnSync("docker", ["image", "inspect", image]).status !== 0)
    throw new Error(
      `the Runner's session image is missing; run bun run runner:image`,
    );
  const creds = credentials();
  rmSync(data, { recursive: true, force: true });
  mkdirSync(data, { recursive: true });
  cpSync(join(repository, "examples/workspace"), workspace, {
    recursive: true,
    filter: (path) =>
      !/^(?:\.env(?:\.|$)|node_modules$|plugins$)/i.test(basename(path)),
  });
  writeFileSync(
    join(workspace, "models.yaml"),
    JSON.stringify({
      version: 1,
      default: { model: "synthetic/main" },
      fallback: { model: "synthetic/go" },
    }),
  );
  writeFileSync(
    join(workspace, "opencode.json"),
    JSON.stringify({
      autoupdate: false,
      share: "disabled",
      permission: { edit: "allow", bash: "allow" },
      provider: {
        synthetic: {
          npm: "@ai-sdk/openai-compatible",
          name: "Synthetic",
          options: {
            baseURL: "http://127.0.0.1:18080/v1",
            apiKey: "synthetic-not-a-key",
          },
          models: {
            main: { name: "Synthetic main" },
            go: { name: "Synthetic fallback" },
          },
        },
      },
    }),
  );
  writeFileSync(
    join(workspace, ".env"),
    "QUATILO_GITHUB_TOKEN=studio-e2e-fake-token\n",
  );
  writeFileSync(
    join(workspace, "orchestrator.yaml"),
    "codeHost:\n  apiUrl: http://127.0.0.1:9\n",
  );
  const port = await freePort();
  const databasePort = await freePort();
  const webPort = await freePort();
  base = `http://127.0.0.1:${port}`;
  web = `http://127.0.0.1:${webPort}`;
  upCommand = [
    "bun",
    cli,
    "up",
    "--workspace",
    workspace,
    "--credentials",
    creds,
    "--data",
    data,
    "--port",
    String(port),
    "--database-port",
    String(databasePort),
    "--web-port",
    String(webPort),
  ];
  up = Bun.spawn(upCommand, {
    stdout: "inherit",
    stderr: "inherit",
    env: { ...process.env, DATABASE_URL: "" },
  });
  await waitFor(
    () =>
      fetch(`${base}/catalog`).then(
        (r) => r.status,
        () => 0,
      ),
    (status) => status === 401,
    120_000,
  );
  const state = JSON.parse(readFileSync(join(data, "state.json"), "utf8"));
  const runner = JSON.parse(readFileSync(join(data, "runner.json"), "utf8"));
  expect(runner.code).toEqual({
    tokenFile: join(data, "code-token"),
    cacheFolder: join(data, "code-cache"),
    apiUrl: "http://127.0.0.1:9",
  });
  expect(readFileSync(runner.code.tokenFile, "utf8")).toBe(
    "studio-e2e-fake-token",
  );
  container = `quatilo-up-${state.id}`;
  db = postgres(
    `postgresql://quatilo:${state.passwords.superuser}@127.0.0.1:${databasePort}/quatilo`,
    {
      max: 1,
      onnotice: () => {},
    },
  );
  for (const person of ["ana", "bea"]) {
    // `quatilo up` created the first account, for a member of the team; the
    // other person gets one, and either now signs in with a known password.
    const account = (command: "add" | "password") =>
      Bun.spawn(["bun", cli, "user", command, person, "--data", data], {
        stdin: new TextEncoder().encode("a-long-password\n"),
        stdout: "inherit",
        stderr: "inherit",
      }).exited;
    expect(
      (await account("add")) === 0 || (await account("password")) === 0,
    ).toBe(true);
    const signedIn = await call("POST", "/sessions", null, {
      username: person,
      password: "a-long-password",
    });
    expect(signedIn.status).toBe(201);
    tokens.set(person, signedIn.body.token as string);
  }
}, 180_000);

afterAll(async () => {
  let cleanupProblem = "";
  try {
    await db?.end({ timeout: 5 });
  } finally {
    if (up !== null && up.exitCode === null) {
      up.kill("SIGINT");
      await up.exited;
    }
    if (container !== "") {
      for (const args of [
        ["rm", "--force", container],
        ["volume", "rm", "--force", container],
      ]) {
        const removed = spawnSync("docker", args, { encoding: "utf8" });
        if (removed.status !== 0 && !removed.stderr.includes("No such"))
          cleanupProblem = `could not remove ${container}: ${removed.stderr}`;
      }
    }
    if (!cleanupProblem) {
      rmSync(data, { recursive: true, force: true });
      rmSync(workspace, { recursive: true, force: true });
    }
  }
  if (cleanupProblem) throw new Error(cleanupProblem);
}, 60_000);

/** Prints why each attempt whose result failed Studio's checks was refused, since each one costs paid requests. */
async function printRefusedResults(sql: Sql) {
  const refused = await sql<
    { flow: string; step: string; problems: string[] }[]
  >`
    select f.flow->>'id' as flow, f.flow->'steps'->r.step_index->>'id' as step, ri.problems
    from quatilo.round_items ri
    join quatilo.rounds r on r.id = ri.round
    join quatilo.flow_runs f on f.id = r.flow_run
    where ri.ending = 'invalid'
    order by ri.seq`;
  for (const r of refused)
    console.error(
      `${suite}: a result of ${r.flow}.${r.step} failed Studio's checks: ${r.problems.join("; ")}`,
    );
}

const roundTimeout = 400_000;

type Field = {
  name: string;
  readOnly: boolean;
  required: boolean;
  value?: unknown;
  input?: unknown;
};

const path = (run: string, step: string) => `/flow-runs/${run}/steps/${step}`;
const state = (b: Body) => (b.step as { state: string }).state;
const current = (b: Body) => b.current as { number: number; fields: Field[] };
const readStep = async (person: string, run: string, step: string) =>
  (await call("GET", path(run, step), person)).body;

/** Waits until the step's round ends, and expects it open. */
async function opened(run: string, step: string): Promise<Body> {
  const body = await waitFor(
    () => readStep("ana", run, step),
    (b) => ["open", "failed", "finished"].includes(state(b)),
    roundTimeout,
  );
  expect(state(body)).toBe("open");
  return body;
}

async function save(
  person: string,
  run: string,
  step: string,
  version: number,
  values: Record<string, string>,
) {
  for (const [field, value] of Object.entries(values))
    expect(
      (
        await call("PUT", `${path(run, step)}/inputs/${field}`, person, {
          version,
          value,
        })
      ).status,
    ).toBe(204);
}

const approve = async (
  person: string,
  run: string,
  step: string,
  version: number,
) =>
  (
    await call("POST", `${path(run, step)}/reactions`, person, {
      version,
      reaction: "approve",
    })
  ).body;

const submit = async (
  person: string,
  run: string,
  step: string,
  version: number,
) =>
  (
    await call("POST", `${path(run, step)}/reactions`, person, {
      version,
      reaction: "request-revision",
    })
  ).body;

/** Every read-only field the flow declares has a value of its type. */
function filled(body: Body, names: readonly string[]) {
  for (const name of names) {
    const field = current(body).fields.find((f) => f.name === name);
    expect(field?.readOnly).toBe(true);
    expect(typeof field?.value).toBe("string");
    expect(String(field?.value ?? "").length).toBeGreaterThan(0);
  }
}

describe("the idea and bet flows through quatilo up and the real Runner", () => {
  test("quatilo up serves the Studio web app, which passes its API calls to Studio", async () => {
    const page = await waitFor(
      () =>
        fetch(`${web}/`).then(
          (r) => r.status,
          () => 0,
        ),
      (status) => status === 200,
      60_000,
    );
    expect(page).toBe(200);
    const passed = await fetch(`${web}/api/catalog`);
    expect(passed.status).toBe(401);
    expect(
      ((await passed.json()) as { error: { code: string } }).error.code,
    ).toBe("unauthenticated");
  }, 70_000);

  let artifact = "";
  let idea = "";
  let bet = "";

  test("bet is refused on a new artifact, since it requires idea", async () => {
    const refused = await call("POST", "/flow-runs", "ana", { flow: "bet" });
    expect(refused.status).toBe(409);
    expect(refused.body.error?.code).toBe("requirements-unmet");
  });

  test(
    "the form waits for a product person, then AI writes the bet card",
    async () => {
      const started = await call("POST", "/flow-runs", "ana", { flow: "idea" });
      expect(started.status).toBe(201);
      artifact = started.body.artifact as string;
      idea = started.body.flowRun as string;
      await save("bea", idea, "register", 1, {
        seen: "Our checkout page times out on slow mobile connections.",
        who: "Mobile buyers outside big cities.",
      });
      expect(await submit("bea", idea, "register", 1)).toEqual({
        state: "open",
      });
      await save("ana", idea, "register", 1, {
        seen: "Buyers abandon carts and come back days later on a laptop.",
        who: "Mobile buyers who switch devices.",
        evidence: "Support tickets mention lost carts every week.",
        "evidence-strength": "existing data",
      });
      expect(await submit("ana", idea, "register", 1)).toEqual({
        state: "writing",
      });
      const registered = await opened(idea, "register");
      expect(current(registered).number).toBe(2);
      expect(current(registered).fields.every((f) => f.readOnly)).toBe(true);
      expect(await approve("ana", idea, "register", 2)).toEqual({
        state: "finished",
      });
      const frame = await opened(idea, "frame");
      expect(current(frame).number).toBe(1);
      filled(frame, [
        "problem",
        "who",
        "evidence",
        "we-believe",
        "will-result-in",
        "we-will-know-when",
        "riskiest-assumption",
        "appetite",
        "non-goals",
      ]);
      expect(
        (frame.current as { files: { path: string }[] }).files.map(
          (f) => f.path,
        ),
      ).toContain("fields.json");
    },
    roundTimeout + 30_000,
  );

  test(
    "answering the card's questions and approving finishes idea, and bet starts on its artifact",
    async () => {
      let frame = await readStep("ana", idea, "frame");
      for (
        let round = 0;
        current(frame).fields.some((f) => !f.readOnly);
        round++
      ) {
        expect(round).toBeLessThan(2);
        const questions = current(frame).fields.filter((f) => !f.readOnly);
        const version = current(frame).number;
        await save(
          "ana",
          idea,
          "frame",
          version,
          Object.fromEntries(
            questions.map((f) => [
              f.name,
              "Test cart recovery with five mobile buyers using a prototype; success is four buyers returning to their saved cart. Support tickets are the existing evidence; no production launch is included.",
            ]),
          ),
        );
        expect(await submit("ana", idea, "frame", version)).toEqual({
          state: "writing",
        });
        frame = await opened(idea, "frame");
      }
      expect(
        await approve("ana", idea, "frame", current(frame).number),
      ).toEqual({
        state: "finished",
      });
      const read = await call("GET", `/artifacts/${artifact}`, "ana");
      expect(read.body.flows).toEqual([
        { id: "idea", name: "Idea", finished: true },
      ]);
      const started = await call("POST", "/flow-runs", "ana", {
        flow: "bet",
        artifact,
      });
      expect(started.status).toBe(201);
      bet = started.body.flowRun as string;
    },
    2 * roundTimeout + 30_000,
  );

  test(
    "each person's observation and verdict stay their own while the version is open",
    async () => {
      const evidence = await opened(bet, "evidence");
      filled(evidence, ["riskiest-assumption", "cheapest-test", "materials"]);
      const anaNote = "Four of five buyers said they would save the cart.";
      await save("ana", bet, "evidence", 1, {
        observed: anaNote,
        verdict: "build",
      });
      const seenByBea = await readStep("bea", bet, "evidence");
      for (const name of ["observed", "verdict"])
        expect(
          current(seenByBea).fields.find((f) => f.name === name)?.input,
        ).toBeNull();
      expect(JSON.stringify(seenByBea)).not.toContain(anaNote);
      const seenByAna = await readStep("ana", bet, "evidence");
      expect(
        current(seenByAna).fields.find((f) => f.name === "observed")?.input,
      ).toBe(anaNote);
      await save("bea", bet, "evidence", 1, {
        observed: "Saving a cart needs an account; two of five had none.",
        verdict: "reframe",
      });
      expect(await submit("ana", bet, "evidence", 1)).toEqual({
        state: "open",
      });
      expect(await submit("bea", bet, "evidence", 1)).toEqual({
        state: "writing",
      });
      const consolidated = await opened(bet, "evidence");
      filled(consolidated, ["observed", "verdict"]);
      if (current(consolidated).fields.some((f) => !f.readOnly))
        console.error(
          "studio e2e: consolidated field access",
          JSON.stringify(
            current(consolidated).fields.map(({ name, readOnly }) => ({
              name,
              readOnly,
            })),
          ),
        );
      expect(current(consolidated).fields.every((f) => f.readOnly)).toBe(true);
      expect(
        await approve("ana", bet, "evidence", current(consolidated).number),
      ).toEqual({ state: "open" });
      expect(
        await approve("bea", bet, "evidence", current(consolidated).number),
      ).toEqual({ state: "finished" });
    },
    roundTimeout + 30_000,
  );

  test(
    "AI consolidates the decision only now; it finishes when product and engineering approve",
    async () => {
      expect(state(await readStep("ana", bet, "evidence"))).toBe("finished");
      const decision = await opened(bet, "decision");
      filled(decision, [
        "evidence-vs-hypothesis",
        "divergence",
        "decision",
        "rationale",
      ]);
      expect(await approve("ana", bet, "decision", 1)).toEqual({
        state: "open",
      });
      expect(await approve("bea", bet, "decision", 1)).toEqual({
        state: "finished",
      });
      const read = await call("GET", `/artifacts/${artifact}`, "ana");
      expect(read.body.flows).toEqual([
        { id: "idea", name: "Idea", finished: true },
        { id: "bet", name: "Bet", finished: true },
      ]);
    },
    roundTimeout + 30_000,
  );

  test("the facts are in order, the processes use only their own database users, and no hash left the API", async () => {
    const sql = db as Sql;
    const facts = async (run: string) => {
      const store = postgresFactStore(sql);
      const found = await store.transaction(async (tx) => ({
        commit: false,
        result: await store.ofFlowRun(tx, run),
      }));
      return found
        .filter((fact) => fact.producer === "studio")
        .map((fact) => fact.type);
    };
    const ideaFacts = await facts(idea);
    expect(ideaFacts.slice(0, 6)).toEqual([
      "flow-run.started",
      "version.recorded",
      "version.revision-requested",
      "version.revision-requested",
      "version.recorded",
      "version.approved",
    ]);
    expect(ideaFacts.slice(-3)).toEqual([
      "version.approved",
      "step.finished",
      "flow-run.finished",
    ]);
    expect(await facts(bet)).toEqual([
      "flow-run.started",
      "version.recorded",
      "version.revision-requested",
      "version.revision-requested",
      "version.recorded",
      "version.approved",
      "version.approved",
      "step.finished",
      "version.recorded",
      "version.approved",
      "version.approved",
      "step.finished",
      "flow-run.finished",
    ]);
    const users = (
      await sql<{ usename: string }[]>`
        select distinct usename from pg_stat_activity
        where datname = 'quatilo' and backend_type = 'client backend' and pid <> pg_backend_pid()
        order by usename`
    ).map((r) => r.usename);
    expect(users).toEqual(["quatilo_components", "quatilo_studio"]);
    expect(answers.join("\n")).not.toContain("sha256:");
  });

  test("restart preserves the account and artifact; logout and password change revoke sessions", async () => {
    await printRefusedResults(db as Sql);
    const before = await call("GET", `/artifacts/${artifact}`, "ana");
    expect(before.status).toBe(200);
    expect(before.body.id).toBe(artifact);
    await (db as Sql).end({ timeout: 5 });
    db = null;
    up?.kill("SIGINT");
    expect(await up?.exited).toBe(0);
    expect(
      spawnSync("docker", ["container", "inspect", container]).status,
    ).not.toBe(0);
    expect(spawnSync("docker", ["volume", "inspect", container]).status).toBe(
      0,
    );

    up = Bun.spawn(upCommand, {
      stdout: "inherit",
      stderr: "inherit",
      env: { ...process.env, DATABASE_URL: "" },
    });
    await waitFor(
      () =>
        fetch(`${base}/catalog`).then(
          (r) => r.status,
          () => 0,
        ),
      (status) => status === 401,
      120_000,
    );
    const signIn = (password: string) =>
      call("POST", "/sessions", null, { username: "ana", password });
    const first = await signIn("a-long-password");
    expect(first.status).toBe(201);
    tokens.set("restart-first", first.body.token as string);
    const after = await call("GET", `/artifacts/${artifact}`, "restart-first");
    expect(after.status).toBe(200);
    expect(after.body).toEqual(before.body);

    expect((await call("DELETE", "/sessions", "restart-first")).status).toBe(
      204,
    );
    expect((await call("GET", "/catalog", "restart-first")).status).toBe(401);

    for (const session of ["restart-second", "restart-third"]) {
      const signedIn = await signIn("a-long-password");
      expect(signedIn.status).toBe(201);
      tokens.set(session, signedIn.body.token as string);
      expect((await call("GET", "/catalog", session)).status).toBe(200);
    }
    expect(tokens.get("restart-second")).not.toBe(tokens.get("restart-third"));
    const changed = Bun.spawn(
      ["bun", cli, "user", "password", "ana", "--data", data],
      {
        stdin: new TextEncoder().encode("a-new-password\n"),
        stdout: "inherit",
        stderr: "inherit",
      },
    );
    expect(await changed.exited).toBe(0);
    for (const session of ["restart-second", "restart-third"])
      expect((await call("GET", "/catalog", session)).status).toBe(401);
    expect((await signIn("a-long-password")).status).toBe(401);
    const newSession = await signIn("a-new-password");
    expect(newSession.status).toBe(201);
    tokens.set("restart-new", newSession.body.token as string);
    expect(
      (await call("GET", `/artifacts/${artifact}`, "restart-new")).status,
    ).toBe(200);
  }, 180_000);
});

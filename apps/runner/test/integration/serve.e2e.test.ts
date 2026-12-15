import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  test,
} from "bun:test";
import { type ChildProcess, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createConnection } from "node:net";
import { dirname, join, resolve } from "node:path";
import { postgresFactStore } from "@quatilo/fact-log";
import { allFacts } from "@quatilo/fact-log/testing";
import { enqueueWork, postgresWorkStore } from "@quatilo/work-queue";
import { sessionRunItem } from "@quatilo/work-queue/testing";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import {
  missingImage,
  pinnedImage,
  testRunnerName,
} from "../fixtures/requests.ts";
import { cheapModel, goModel } from "./opencode-container.ts";
import {
  credentialsPath,
  integrationFile,
  repoRoot,
  runnerContainers,
  sessionWorkspace,
} from "./setup.ts";

const file = integrationFile("serve-e2e", { credentials: true });
const mainTs = resolve(import.meta.dir, "../../src/main.ts");
const sql = postgres(databaseUrl(), { max: 2, onnotice: () => {} });
type Json = Record<string, unknown>;

afterAll(async () => {
  // The name locks of this test process's Runners, all stopped by now.
  for (const lock of readdirSync("/tmp"))
    if (lock.startsWith(`quatilo-runner-${testRunnerName}-`))
      rmSync(join("/tmp", lock), { force: true });
  await sql.end({ timeout: 5 });
});

beforeEach(async () => {
  await recreateDatabase(sql);
});

afterEach(() => {
  for (const name of readdirSync(file.folder()))
    rmSync(join(file.folder(), name), { recursive: true, force: true });
});

const inputs = {
  "brief.md": "# Brief\n\nCheckout errors go unnoticed.\n",
  "images/flow.txt": "start -> pay -> done\n",
};

type Served = Readonly<{
  child: ChildProcess;
  ended: Promise<
    Readonly<{ code: number | null; stdout: string; stderr: string }>
  >;
  runs: string;
  control: string | null;
  /** Standard error so far. */
  stderr: () => string;
}>;

/** Starts `runner serve` as its own process group with a configuration of its own. */
function startServe(
  label: string,
  config: Json = {},
  url: string = databaseUrl(),
  withControl: boolean | string = false,
): Served {
  const root = join(file.folder(), label);
  const runs = join(root, "runs");
  mkdirSync(runs, { recursive: true });
  const control =
    typeof withControl === "string"
      ? withControl
      : withControl
        ? join(mkdtempSync("/tmp/q-control-"), "socket")
        : null;
  const configFile = join(root, "config.json");
  writeFileSync(
    configFile,
    JSON.stringify({
      name: `${testRunnerName}-${label}`,
      image: pinnedImage,
      runsFolder: runs,
      credentialsFolder: credentialsPath(),
      memoryMiB: 1024,
      cpus: 1,
      processLimit: 256,
      unreachableGraceSeconds: 60,
      ...config,
    }),
  );
  const child = spawn(
    "bun",
    [
      mainTs,
      "serve",
      "--config",
      configFile,
      "--workspace",
      sessionWorkspace(),
      ...(control ? ["--control", control] : []),
    ],
    {
      cwd: repoRoot,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, DATABASE_URL: url },
    },
  );
  let stdout = "";
  let stderr = "";
  child.stdout?.on("data", (c: Buffer) => {
    stdout += c.toString("utf8");
  });
  child.stderr?.on("data", (c: Buffer) => {
    stderr += c.toString("utf8");
  });
  const ended = new Promise<{
    code: number | null;
    stdout: string;
    stderr: string;
  }>((done) => child.on("close", (code) => done({ code, stdout, stderr })));
  return { child, ended, runs, control, stderr: () => stderr };
}

const stopServe = async (served: Served) => {
  served.child.kill("SIGTERM");
  return served.ended;
};

async function controlRequest(
  path: string,
  action: "probe" | "drain" | "force" | "hold" | "status" | "pid",
) {
  return new Promise<string>((done, reject) => {
    const socket = createConnection(path);
    let response = "";
    socket.setTimeout(2000, () => socket.destroy(new Error("control timeout")));
    socket.on("error", reject);
    socket.on("connect", () =>
      socket.write(`quatilo-runner-control-v1 ${action}\n`),
    );
    socket.on("data", (bytes) => {
      response += bytes.toString("utf8");
    });
    socket.on("end", () => done(response));
  });
}

/** Stores the inputs in quatilo.contents, as Studio would, and enqueues one item. */
async function enqueue(
  session: Json,
  rollback = false,
  extra: Json = {},
): Promise<string> {
  const files = await Promise.all(
    Object.entries(inputs).map(async ([path, text]) => {
      const hash = `sha256:${createHash("sha256").update(text).digest("hex")}`;
      await sql`insert into quatilo.contents (hash, bytes, size)
        values (${hash}, ${Buffer.from(text)}, ${Buffer.byteLength(text)})
        on conflict do nothing`;
      return { path, hash };
    }),
  );
  const base = sessionRunItem();
  const item = {
    ...base,
    payload: {
      session: {
        instructions: "Follow the skill exactly.",
        skill: "write-output",
        model: cheapModel,
        contextLimit: 200000,
        timeoutSeconds: 300,
        ...session,
      },
      versions: [{ name: "brief", version: 1, files }],
      input: { comment: "Keep the first release small." },
      ...extra,
    },
  };
  const store = postgresWorkStore(sql);
  await store.transaction(async (tx) => ({
    commit: !rollback,
    result: await enqueueWork(store, tx, [item]),
  }));
  return base.id as string;
}

const factsOf = async (id: string) =>
  (await allFacts(postgresFactStore(sql)))
    .filter((fact) => fact.causedBy === id)
    .map((fact) => ({
      type: fact.type as string,
      payload: fact.payload as Json,
      producer: fact.producer as string,
    }));

/** Waits for the fact that says the item ended, completed or given up. */
async function ended(id: string, timeoutMs: number): Promise<Json> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const facts = await factsOf(id);
    const end = facts.find(
      (f) =>
        f.type === "run.attempt-ended" &&
        (f.payload.item === "completed" || f.payload.item === "given-up"),
    );
    if (end) return end.payload;
    await Bun.sleep(250);
  }
  throw new Error(`item ${id} did not end within ${timeoutMs} ms`);
}

/** The item's facts once run.finished, written after the item's end, is there. */
async function finishedFacts(id: string, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (true) {
    const facts = await factsOf(id);
    if (facts.some((f) => f.type === "run.finished")) return facts;
    if (Date.now() >= deadline)
      throw new Error(
        `item ${id} has no run.finished within ${timeoutMs} ms; its facts: ${facts.map((f) => f.type).join(", ") || "none"}`,
      );
    await Bun.sleep(250);
  }
}

type Evidence = {
  sessions: {
    id: string;
    parentId: string | null;
    model: string;
    messages: unknown;
    usage: unknown;
  }[];
  unreadable: string[];
};

const content = async (hash: string): Promise<Uint8Array | null> => {
  const [row] = await sql<{ bytes: Uint8Array }[]>`
    select bytes from quatilo.contents where hash = ${hash}`;
  return row ? new Uint8Array(row.bytes) : null;
};

const evidenceOf = async (result: Json | null): Promise<Evidence | null> => {
  const hash = (result?.evidence as { messages?: string } | null)?.messages;
  if (hash === undefined) return null;
  const bytes = await content(hash);
  return bytes
    ? (JSON.parse(new TextDecoder().decode(bytes)) as Evidence)
    : null;
};

const nothingLeft = (served: Served) => {
  expect(runnerContainers()).toEqual([]);
  expect(readdirSync(served.runs).filter((n) => n !== "places")).toEqual([]);
};

describe("runner serve, with no model call", () => {
  test("a persistent upgrade fence holds a restarted runner before database access", async () => {
    const folder = mkdtempSync("/tmp/q-control-");
    const control = join(folder, "socket");
    writeFileSync(`${control}.hold`, "a".repeat(64), { mode: 0o600 });
    const url = "postgresql://quatilo:quatilo@127.0.0.1:1/quatilo";
    const held = startServe("upgrade-fenced", {}, url, control);
    try {
      await stderrLine(held, /runner held for upgrade/);
      expect(await controlRequest(control, "status")).toBe(
        "quatilo-runner-control-v1 fenced\n",
      );
      expect(held.stderr()).not.toContain("PostgreSQL does not answer");
      expect((await stopServe(held)).code).toBe(0);
      rmSync(`${control}.hold`);
      const resumed = startServe("upgrade-fenced", {}, url, control);
      try {
        await stderrLine(resumed, /PostgreSQL does not answer/);
        expect((await stopServe(resumed)).code).toBe(0);
      } finally {
        if (resumed.child.exitCode === null) await stopServe(resumed);
      }
    } finally {
      if (held.child.exitCode === null) await stopServe(held);
      rmSync(folder, { recursive: true, force: true });
    }
  }, 30_000);

  test("a held runner stays alive after draining until its supervisor stops it", async () => {
    const served = startServe(
      "upgrade-hold-no-db",
      {},
      "postgresql://quatilo:quatilo@127.0.0.1:1/quatilo",
      true,
    );
    try {
      await stderrLine(served, /PostgreSQL does not answer/);
      writeFileSync(`${served.control}.hold`, "a".repeat(64), { mode: 0o600 });
      expect(await controlRequest(served.control as string, "hold")).toBe(
        "quatilo-runner-control-v1 draining\n",
      );
      let status = "";
      for (let i = 0; i < 50; i++) {
        status = await controlRequest(served.control as string, "status");
        if (status === "quatilo-runner-control-v1 drained\n") break;
        await Bun.sleep(100);
      }
      expect(status).toBe("quatilo-runner-control-v1 drained\n");
      expect(served.child.exitCode).toBeNull();
      const end = await stopServe(served);
      expect(end.code).toBe(0);
    } finally {
      if (served.child.exitCode === null) await stopServe(served);
      if (served.control)
        rmSync(dirname(served.control), { recursive: true, force: true });
    }
    nothingLeft(served);
  }, 30_000);

  test("upgrade drain stops while PostgreSQL is unavailable", async () => {
    const served = startServe(
      "upgrade-drain-no-db",
      {},
      "postgresql://quatilo:quatilo@127.0.0.1:1/quatilo",
      true,
    );
    try {
      await stderrLine(served, /PostgreSQL does not answer/);
      expect(await controlRequest(served.control as string, "probe")).toBe(
        "quatilo-runner-control-v1 ready\n",
      );
      expect(await controlRequest(served.control as string, "pid")).toBe(
        `quatilo-runner-control-v1 pid ${served.child.pid}\n`,
      );
      expect(await controlRequest(served.control as string, "drain")).toBe(
        "quatilo-runner-control-v1 draining\n",
      );
      const end = await served.ended;
      expect(end.code).toBe(0);
      expect(end.stderr).toContain("runner draining for upgrade");
    } finally {
      if (served.child.exitCode === null) await stopServe(served);
      if (served.control)
        rmSync(dirname(served.control), { recursive: true, force: true });
    }
    nothingLeft(served);
  }, 30_000);

  test("PostgreSQL that does not answer at start is waited for, reported, and SIGTERM still ends the process with 0 (FR-021)", async () => {
    const served = startServe(
      "no-database",
      {},
      "postgresql://quatilo:quatilo@127.0.0.1:1/quatilo",
    );
    let stderr = "";
    served.child.stderr?.on("data", (c: Buffer) => {
      stderr += c.toString("utf8");
    });
    const deadline = Date.now() + 15_000;
    while (
      !stderr.includes("PostgreSQL does not answer") &&
      Date.now() < deadline
    )
      await Bun.sleep(100);
    expect(stderr).toContain("PostgreSQL does not answer");
    expect(served.child.exitCode).toBeNull();
    const end = await stopServe(served);
    expect(end.code).toBe(0);
  }, 30_000);

  test("an invalid configuration exits 2 having claimed nothing", async () => {
    const id = await enqueue({});
    const served = startServe("invalid-config", { cpu: 2 });
    const end = await served.ended;
    expect(end.code).toBe(2);
    expect(end.stderr).toMatch(/configuration/);
    const [row] =
      await sql`select state from quatilo.work_items where id = ${id}`;
    expect(row?.state).toBe("waiting");
  });

  test("a malformed DATABASE_URL exits 2 having claimed nothing", async () => {
    const end = await startServe("bad-url", {}, "not a url").ended;
    expect(end.code).toBe(2);
    expect(end.stderr).toMatch(/DATABASE_URL is not a postgres/);
  });

  test("a rolled-back enqueue is never claimed, and SIGTERM when idle exits 0", async () => {
    const served = startServe("rollback");
    await Bun.sleep(1500);
    await enqueue({}, true);
    await Bun.sleep(1500);
    expect((await sql`select * from quatilo.work_items`).length).toBe(0);
    const end = await stopServe(served);
    expect(end.code).toBe(0);
    nothingLeft(served);
  }, 30_000);

  test("a skill missing from the workspace fails with request-invalid, starts nothing, and gives the item up after one attempt at the default limit (US3 scenario 4)", async () => {
    const served = startServe("missing-skill");
    try {
      const id = await enqueue({ skill: "no-such-skill" });
      const end = await ended(id, 30_000);
      expect(end).toMatchObject({
        attempt: 1,
        ending: "result",
        item: "given-up",
        result: { outcome: "failed", diagnostic: "request-invalid" },
        attempts: [
          { attempt: 1, ending: "failed", diagnostic: "request-invalid" },
        ],
      });
      const facts = await finishedFacts(id);
      expect(facts.map((f) => f.type)).toEqual([
        "run.refused",
        "run.attempt-ended",
        "run.finished",
      ]);
      expect(
        String((facts[0]?.payload.problems as string[] | undefined)?.[0]),
      ).toMatch(/no-such-skill/);
      expect(facts.every((f) => f.producer === "runner")).toBe(true);
    } finally {
      expect((await stopServe(served)).code).toBe(0);
    }
    nothingLeft(served);
  }, 60_000);

  test("a code session through the queue on a Runner without code configuration: the payload's code is accepted, the item is refused with request-invalid and given up (spec 015)", async () => {
    const served = startServe("code-unconfigured");
    try {
      const id = await enqueue({}, false, {
        code: { branch: "quatilo/art-1", prepare: "from-scratch" },
      });
      const end = await ended(id, 30_000);
      expect(end).toMatchObject({
        item: "given-up",
        result: { outcome: "failed", diagnostic: "request-invalid" },
      });
      const facts = await finishedFacts(id);
      expect(facts.map((f) => f.type)).toEqual([
        "run.refused",
        "run.attempt-ended",
        "run.finished",
      ]);
      expect(
        (facts[0]?.payload.problems as string[] | undefined)?.join("\n"),
      ).toContain("this Runner has no code configuration");
    } finally {
      expect((await stopServe(served)).code).toBe(0);
    }
    nothingLeft(served);
  }, 60_000);

  test("an image missing from the machine fails three attempts with image-missing, then the item is given up; nothing is pulled (US2 scenario 8)", async () => {
    const served = startServe("image-missing", { image: missingImage });
    try {
      const id = await enqueue({});
      const end = await ended(id, 60_000);
      expect(end.item).toBe("given-up");
      expect(end.attempts).toMatchObject(
        [1, 2, 3].map((attempt) => ({
          attempt,
          ending: "failed",
          diagnostic: "image-missing",
          holder: { name: `${testRunnerName}-image-missing` },
        })),
      );
      const attempts = (await factsOf(id)).filter(
        (f) => f.type === "run.attempt-ended",
      );
      expect(attempts.map((f) => f.payload.item)).toEqual([
        "waiting",
        "waiting",
        "given-up",
      ]);
      expect(
        spawnSync("docker", ["image", "inspect", missingImage]).status,
      ).not.toBe(0);
    } finally {
      expect((await stopServe(served)).code).toBe(0);
    }
    nothingLeft(served);
  }, 90_000);
});

describe("runner serve, with scripted model responses", () => {
  test("forced upgrade cancels the active attempt and records why", async () => {
    const served = startServe("upgrade-force", {}, databaseUrl(), true);
    try {
      const id = await enqueue({ skill: "wait" });
      const deadline = Date.now() + 120_000;
      let started = false;
      while (Date.now() < deadline) {
        if (
          (await factsOf(id)).some((f) => f.type === "run.instructions-sent")
        ) {
          started = true;
          break;
        }
        await Bun.sleep(100);
      }
      expect(started).toBe(true);
      expect(await controlRequest(served.control as string, "force")).toBe(
        "quatilo-runner-control-v1 cancelling\n",
      );
      const end = await served.ended;
      expect(end.code).toBe(0);
      expect(end.stderr).toContain(
        "runner cancelling active attempts for forced upgrade",
      );
      const attempts = (await factsOf(id)).filter(
        (fact) => fact.type === "run.attempt-ended",
      );
      expect(
        attempts.map((fact) => (fact.payload.result as Json).diagnostic),
      ).toEqual(["cancelled"]);
      const [row] =
        await sql`select state from quatilo.work_items where id = ${id}`;
      expect(row?.state).toBe("waiting");
    } finally {
      if (served.child.exitCode === null) await stopServe(served);
      if (served.control)
        rmSync(dirname(served.control), { recursive: true, force: true });
    }
    nothingLeft(served);
  }, 180_000);

  test("upgrade drain finishes the active claim and leaves later work waiting", async () => {
    const served = startServe(
      "upgrade-drain",
      { runsAtOnce: 1 },
      databaseUrl(),
      true,
    );
    try {
      const active = await enqueue({ skill: "orchestrate", model: goModel });
      const deadline = Date.now() + 120_000;
      let started = false;
      while (Date.now() < deadline) {
        if (
          (await factsOf(active)).some(
            (f) => f.type === "run.container-started",
          )
        ) {
          started = true;
          break;
        }
        await Bun.sleep(100);
      }
      expect(started).toBe(true);
      expect(
        (await factsOf(active)).some((f) => f.type === "run.attempt-ended"),
      ).toBe(false);
      expect(await controlRequest(served.control as string, "drain")).toBe(
        "quatilo-runner-control-v1 draining\n",
      );
      await stderrLine(served, /runner draining for upgrade/);
      const waiting = await enqueue({ skill: "orchestrate", model: goModel });
      const end = await served.ended;
      expect(end.code).toBe(0);
      expect((await ended(active, 30_000)).item).toBe("completed");
      const [row] =
        await sql`select state from quatilo.work_items where id = ${waiting}`;
      expect(row?.state).toBe("waiting");
    } finally {
      if (served.child.exitCode === null) await stopServe(served);
      if (served.control)
        rmSync(dirname(served.control), { recursive: true, force: true });
    }
    nothingLeft(served);
  }, 180_000);

  test("held drain finishes active work and stays idle until stopped", async () => {
    const served = startServe(
      "upgrade-hold",
      { runsAtOnce: 1 },
      databaseUrl(),
      true,
    );
    try {
      const active = await enqueue({ skill: "orchestrate", model: goModel });
      const deadline = Date.now() + 120_000;
      while (
        Date.now() < deadline &&
        !(await factsOf(active)).some((f) => f.type === "run.container-started")
      )
        await Bun.sleep(100);
      expect(
        (await factsOf(active)).some((f) => f.type === "run.container-started"),
      ).toBe(true);
      writeFileSync(`${served.control}.hold`, "a".repeat(64), { mode: 0o600 });
      expect(await controlRequest(served.control as string, "hold")).toBe(
        "quatilo-runner-control-v1 draining\n",
      );
      const waiting = await enqueue({ skill: "orchestrate", model: goModel });
      expect((await ended(active, 30_000)).item).toBe("completed");
      let status = "";
      for (let i = 0; i < 50; i++) {
        status = await controlRequest(served.control as string, "status");
        if (status === "quatilo-runner-control-v1 drained\n") break;
        await Bun.sleep(100);
      }
      expect(status).toBe("quatilo-runner-control-v1 drained\n");
      expect(served.child.exitCode).toBeNull();
      const [row] =
        await sql`select state from quatilo.work_items where id = ${waiting}`;
      expect(row?.state).toBe("waiting");
      expect((await stopServe(served)).code).toBe(0);
    } finally {
      if (served.child.exitCode === null) await stopServe(served);
      if (served.control)
        rmSync(dirname(served.control), { recursive: true, force: true });
    }
    nothingLeft(served);
  }, 180_000);

  test("an orchestrated run through the queue: scripted main and children, claimed within a second, completed, content and facts in PostgreSQL (US1, US4, SC-007)", async () => {
    const served = startServe("orchestrated");
    let id = "";
    try {
      await Bun.sleep(1500);
      id = await enqueue({ skill: "orchestrate", model: goModel });
      const end = await ended(id, 400_000);
      expect(end).toMatchObject({
        ending: "result",
        item: "completed",
        attempts: [{ attempt: 1, ending: "completed", diagnostic: null }],
        result: {
          runId: id,
          attempt: 1,
          outcome: "succeeded",
          diagnostic: null,
        },
      });
      const [timing] = await sql<{ ms: number }[]>`
        select (extract(epoch from a.claimed_at - i.enqueued_at) * 1000)::float8 as ms
        from quatilo.work_items i join quatilo.work_attempts a on a.item_id = i.id
        where i.id = ${id} and a.attempt = 1`;
      expect(timing?.ms ?? Infinity).toBeLessThan(1000);
      const result = end.result as Json;
      const files = (
        result.output as {
          files: { path: string; hash: string; size: number }[];
        }
      ).files;
      for (const f of files)
        expect((await content(f.hash))?.byteLength).toBe(f.size);
      for (const name of ["a.txt", "b.txt"]) {
        const f = files.find((x) => x.path === name);
        expect(
          new TextDecoder().decode(
            (await content(f?.hash ?? "")) ?? new Uint8Array(),
          ),
        ).toMatch(/^met /);
      }
      const evidence = await evidenceOf(result);
      expect(evidence?.unreadable).toEqual([]);
      const sessions = evidence?.sessions ?? [];
      const mains = sessions.filter((s) => s.parentId === null);
      expect(mains).toHaveLength(1);
      expect(new Set(sessions.map((s) => s.id)).size).toBe(sessions.length);
      const main = mains[0];
      expect(main?.model).toBe(goModel);
      const children = sessions.filter((s) => s.parentId === main?.id);
      expect(children.map((c) => c.model)).toContain(goModel);
      expect(children.map((c) => c.model)).toContain(cheapModel);
      for (const session of sessions) {
        const visited = new Set<string>();
        let current = session;
        while (current.parentId !== null) {
          expect(visited.has(current.id)).toBe(false);
          visited.add(current.id);
          const parent = sessions.find((s) => s.id === current.parentId);
          expect(parent).toBeDefined();
          if (parent === undefined || visited.has(parent.id))
            throw new Error("session evidence has an invalid parent chain");
          current = parent;
        }
        expect(current.id).toBe(main?.id);
      }
      expect(sessions.every((s) => s.usage !== null)).toBe(true);
      const facts = await finishedFacts(id);
      expect(facts.filter((f) => f.type === "run.attempt-ended")).toHaveLength(
        1,
      );
      const types = facts.map((f) => f.type);
      expect(types).toEqual([
        "run.validated",
        "run.waiting-for-place",
        "run.place-taken",
        "run.prepared",
        "run.container-started",
        "run.instructions-sent",
        "run.evidence-stored",
        "run.container-removed",
        "run.output-collected",
        "run.attempt-ended",
        "run.finished",
      ]);
    } finally {
      expect((await stopServe(served)).code).toBe(0);
    }
    nothingLeft(served);
  }, 480_000);

  test("a scripted credential refusal gives up the work after one attempt", async () => {
    const served = startServe("refused-key", { attemptLimit: 1 });
    let id = "";
    try {
      id = await enqueue({ model: "synthetic/refused", timeoutSeconds: 120 });
      const end = await ended(id, 300_000);
      expect(end).toMatchObject({
        attempt: 1,
        ending: "result",
        item: "given-up",
        result: { outcome: "failed", diagnostic: "provider-failed" },
        attempts: [
          { attempt: 1, ending: "failed", diagnostic: "provider-failed" },
        ],
      });
      const evidence = await evidenceOf(end.result as Json);
      expect(JSON.stringify(evidence)).toContain('"type":"provider.auth"');
      expect(JSON.stringify(evidence)).toContain('"status":401');
    } finally {
      expect((await stopServe(served)).code).toBe(0);
    }
    nothingLeft(served);
  }, 360_000);

  test("SIGTERM while a session waits: exit 0, the attempt fails with cancelled and the item waits again (US1 scenario 7)", async () => {
    const served = startServe("sigterm");
    let id = "";
    try {
      id = await enqueue({ skill: "wait" });
      const deadline = Date.now() + 240_000;
      while (Date.now() < deadline) {
        const types = (await factsOf(id)).map((f) => f.type);
        if (types.includes("run.instructions-sent")) break;
        await Bun.sleep(250);
      }
      await Bun.sleep(3000);
    } finally {
      const end = await stopServe(served);
      expect(end.code).toBe(0);
    }
    const attempts = (await factsOf(id)).filter(
      (f) => f.type === "run.attempt-ended",
    );
    expect(
      attempts.map((f) => [
        f.payload.item,
        (f.payload.result as Json).diagnostic,
      ]),
    ).toEqual([["waiting", "cancelled"]]);
    const [row] =
      await sql`select state from quatilo.work_items where id = ${id}`;
    expect(row?.state).toBe("waiting");
    nothingLeft(served);
  }, 300_000);
});

/** Waits until `served` wrote a line matching `pattern` on standard error. */
async function stderrLine(
  served: Served,
  pattern: RegExp,
  timeoutMs = 30_000,
): Promise<RegExpExecArray> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const found = pattern.exec(served.stderr());
    if (found) return found;
    if (served.child.exitCode !== null) break;
    await Bun.sleep(100);
  }
  throw new Error(`no line ${pattern} on standard error: ${served.stderr()}`);
}

/** The name and instance `serve` reports at start. */
const identityOf = async (served: Served) => {
  const [, name = "", instance = ""] = await stderrLine(
    served,
    /runner (\S+), instance (\S+)/,
  );
  return { name, instance };
};

const exitOf = (served: Served, timeoutMs = 30_000) =>
  Promise.race([
    served.ended,
    Bun.sleep(timeoutMs).then(() => {
      throw new Error("serve did not exit");
    }),
  ]);

/** Every item has ended, completed or given up. */
async function allEnded(timeoutMs: number): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const [row] = await sql<{ open: number }[]>`
      select count(*)::int as open from quatilo.work_items
      where state not in ('completed', 'given-up')`;
    if (row?.open === 0) return;
    await Bun.sleep(250);
  }
  throw new Error(`the items did not end within ${timeoutMs} ms`);
}

describe("runner serve, identity and cleanup at start (spec 006), with no paid request", () => {
  test("two serve processes with different names on one queue: every attempt and every Runner fact names the process that claimed it (SC-001)", async () => {
    const a = startServe("two-a");
    let b: Served | null = null;
    try {
      const first = await identityOf(a);
      // A alone takes the first ten; B starts while A still runs; then A
      // stops and B alone takes the last ten, so both names are on the queue
      // whatever the timing.
      for (let i = 0; i < 10; i += 1) await enqueue({ skill: "no-such-skill" });
      await allEnded(60_000);
      b = startServe("two-b");
      const second = await identityOf(b);
      a.child.kill("SIGTERM");
      expect((await exitOf(a)).code).toBe(0);
      for (let i = 0; i < 10; i += 1) await enqueue({ skill: "no-such-skill" });
      const claimers = new Map([
        [`${first.name}/${first.instance}`, first.name],
        [`${second.name}/${second.instance}`, second.name],
      ]);
      await allEnded(60_000);
      const attempts = await sql<
        { item_id: string; attempt: number; claimed_by: string }[]
      >`select item_id::text, attempt, claimed_by from quatilo.work_attempts`;
      expect(new Set(attempts.map((r) => r.claimed_by))).toEqual(
        new Set(claimers.keys()),
      );
      const facts = (await allFacts(postgresFactStore(sql)))
        .filter((fact) => fact.producer === "runner")
        .map((fact) => ({
          caused_by: fact.causedBy as string,
          actor_id: (fact.actor as { id: string }).id,
          payload: fact.payload as Json,
          type: fact.type as string,
        }));
      expect(facts.length).toBeGreaterThan(0);
      for (const fact of facts) {
        const row = attempts.find(
          (r) =>
            r.item_id === fact.caused_by &&
            r.attempt === (fact.payload.attempt as number),
        );
        const name = claimers.get(row?.claimed_by ?? "");
        expect(fact.actor_id).toBe(`runner/${name}`);
        if (fact.type === "run.attempt-ended")
          expect(fact.payload.holder).toEqual(
            name === first.name ? first : second,
          );
      }
    } finally {
      for (const served of [a, b])
        if (served !== null && served.child.exitCode === null)
          served.child.kill("SIGTERM");
      await Promise.all([a.ended, b?.ended]);
    }
    nothingLeft(a);
    if (b !== null) nothingLeft(b);
  }, 240_000);

  test("a second serve with the same name on the machine exits 2 and removes nothing (SC-004)", async () => {
    const first = startServe("same-name");
    try {
      const { name } = await identityOf(first);
      const second = startServe("same-name-2", { name });
      const end = await exitOf(second);
      expect(end.code).toBe(2);
      expect(end.stderr).toContain(
        `another runner serve named ${name} runs on this machine`,
      );
      expect(end.stderr).not.toContain("cleanup:");
      expect(first.child.exitCode).toBeNull();
    } finally {
      expect((await stopServe(first)).code).toBe(0);
    }
  }, 60_000);

  test("a name lock file that is a link exits 2 (FR-004)", async () => {
    const name = `${testRunnerName}-link`;
    const lock = `/tmp/quatilo-runner-${name}.lock`;
    const target = join(file.folder(), "link-target");
    writeFileSync(target, "");
    rmSync(lock, { force: true });
    symlinkSync(target, lock);
    try {
      const served = startServe("link", { name });
      const end = await exitOf(served);
      expect(end.code).toBe(2);
      expect(end.stderr).toContain(`the name lock ${lock} cannot be used`);
    } finally {
      rmSync(lock, { force: true });
      rmSync(target, { force: true });
    }
  }, 60_000);

  test("a serve killed with SIGKILL leaves its container and folder; restarted with the same name it removes them before claiming, and the expired attempt names the killed instance (US2, SC-003)", async () => {
    const keys = join(file.folder(), "empty-keys");
    mkdirSync(keys, { recursive: true });
    // No key: whatever the kill's timing, no provider accepts a request.
    const config = {
      credentialsFolder: keys,
      leaseSeconds: 6,
      renewSeconds: 2,
      attemptLimit: 1,
    };
    const killed = startServe("killed", config);
    const first = await identityOf(killed);
    const id = await enqueue({ skill: "wait" });
    const deadline = Date.now() + 120_000;
    while (Date.now() < deadline) {
      const types = (await factsOf(id)).map((f) => f.type);
      if (types.includes("run.container-started")) break;
      await Bun.sleep(100);
    }
    killed.child.kill("SIGKILL");
    await killed.ended;
    const left = runnerContainers();
    expect(left.length).toBe(1);
    expect(readdirSync(killed.runs).filter((n) => n !== "places")).toEqual([
      `${id}-1`,
    ]);

    const restarted = startServe("killed", config);
    try {
      const again = await identityOf(restarted);
      expect(again.name).toBe(first.name);
      expect(again.instance).not.toBe(first.instance);
      await stderrLine(
        restarted,
        new RegExp(`removed the leftover container ${left[0]}`),
      );
      await stderrLine(restarted, /removed the leftover run folder .*-1/);
      expect(runnerContainers()).toEqual([]);
      expect(readdirSync(restarted.runs).filter((n) => n !== "places")).toEqual(
        [],
      );
      const end = await ended(id, 60_000);
      expect(end).toMatchObject({
        ending: "lease-expired",
        item: "given-up",
        holder: first,
        attempts: [{ attempt: 1, ending: "lease-expired", holder: first }],
      });
      const [fact] = (await allFacts(postgresFactStore(sql)))
        .filter((f) => f.causedBy === id && f.type === "run.attempt-ended")
        .map((f) => ({ actor_id: (f.actor as { id: string }).id }));
      expect(fact?.actor_id).toBe(`runner/${first.name}`);
    } finally {
      expect((await stopServe(restarted)).code).toBe(0);
    }
    nothingLeft(restarted);
  }, 240_000);
});

test("no serve test leaves a key folder", () => {
  expect(existsSync(join(file.folder(), "keys-without-go"))).toBe(false);
});

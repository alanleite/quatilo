// Times Studio rounds through a real `quatilo up`: starts it on free ports
// with its own PostgreSQL, walks the example workspace's bet cycle through the
// API as its people, and prints where each round's time went, phase by phase
// and model turn by model turn, from the queue, the facts and the round's
// evidence (spec 012, FR-008). Each iteration runs, on one artifact, the
// rounds named in --rounds, in this order: `frame`, the idea flow's AI step;
// `frame-revision`, a revision of it after a comment; `evidence`, the bet
// flow's first step; `decision`, its second, after two people recorded what
// they observed. It calls a paid model: two or three requests a round.
//
//   bun scripts/time-rounds.ts --workspace <folder> --credentials <folder>
//     [--iterations <n>] [--rounds frame,frame-revision,evidence,decision]
//     [--repository <checkout>] [--json <file>] [--evidence <folder>]
//
// --repository runs `quatilo up` from another checkout, such as main's, to
// time it with this script. The workspace needs the bet cycle's flows and a
// team where `caio` holds product and engineering and `bea` engineering, as
// examples/workspace has.
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import postgres, { type Sql } from "postgres";

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at === -1 ? undefined : args[at + 1];
};
const repository = resolve(option("repository") ?? join(import.meta.dir, ".."));
const cli = join(repository, "apps/cli/src/main.ts");
const workspace = resolve(option("workspace") ?? "");
const credentials = resolve(option("credentials") ?? "");
const iterations = Number(option("iterations") ?? "1");
const wanted = new Set(
  (option("rounds") ?? "frame,frame-revision,evidence").split(","),
);
const jsonOut = option("json");
const evidenceOut = option("evidence");
if (option("workspace") === undefined || option("credentials") === undefined) {
  console.error(
    "usage: bun scripts/time-rounds.ts --workspace <folder> --credentials <folder> [--iterations <n>] [--rounds frame,frame-revision,evidence,decision] [--repository <checkout>] [--json <file>] [--evidence <folder>]",
  );
  process.exit(2);
}

const register = {
  seen: "Os pacientes de clínicas pequenas esquecem as consultas e a clínica perde horários; confirmar por telefone toma a manhã da recepção.",
  who: "Recepcionistas de clínicas pequenas e os pacientes delas.",
  evidence:
    "Três recepcionistas contaram que ligam para todos os pacientes do dia seguinte.",
  "evidence-strength": "user conversations",
};
const answer = "Clínicas com até cinco profissionais, primeiro.";
const comment =
  "Na verdade o problema maior é o paciente que remarca em cima da hora: queremos que ele remarque sozinho pelo WhatsApp, sem ligar.";
const observed = {
  caio: {
    observed: "Quatro de cinco pacientes remarcaram pelo link sem ligar.",
    verdict: "build",
  },
  bea: {
    observed: "Dois pacientes não acharam o link na mensagem.",
    verdict: "reframe",
  },
};
const password = "a-long-password-for-timing";

const freePort = (): number => {
  const probe = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: () => new Response(),
  });
  const port = probe.port as number;
  probe.stop(true);
  return port;
};

const data = join(repository, ".studio-test", `time-${process.pid}`);
rmSync(data, { recursive: true, force: true });
mkdirSync(data, { recursive: true });
const port = freePort();
const base = `http://127.0.0.1:${port}`;
const up = Bun.spawn(
  [
    "bun",
    cli,
    "up",
    "--workspace",
    workspace,
    "--credentials",
    credentials,
    "--data",
    data,
    "--port",
    String(port),
    "--database-port",
    String(freePort()),
    "--web-port",
    String(freePort()),
  ],
  {
    stdout: "ignore",
    stderr: "pipe",
    env: { ...process.env, DATABASE_URL: "" },
  },
);

let db: Sql | null = null;
let container = "";
const tokens = new Map<string, string>();

const call = async (
  method: string,
  path: string,
  person: string,
  body?: unknown,
): Promise<Record<string, unknown>> => {
  const response = await fetch(`${base}${path}`, {
    method,
    headers: {
      authorization: `Bearer ${tokens.get(person) ?? ""}`,
      ...(body === undefined ? {} : { "content-type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  if (!response.ok)
    throw new Error(`${method} ${path} → ${response.status} ${text}`);
  return text === "" ? {} : JSON.parse(text);
};

type Field = Readonly<{
  name: string;
  readOnly: boolean;
  component: string;
}>;
type StepView = Readonly<{
  step: { state: string };
  current: { number: number; fields: Field[] } | null;
}>;

const stepPath = (run: string, step: string) =>
  `/flow-runs/${run}/steps/${step}`;

/** The error OpenCode reported in the last attempt of a flow run, from its evidence, to say why a round failed. */
async function lastError(run: string): Promise<string> {
  if (db === null) return "";
  const [row] = await db<{ hash: string | null }[]>`
    select payload->'result'->'evidence'->>'messages' as hash from quatilo.facts
    where type = 'run.attempt-ended' and flow_run = ${run} order by order_number desc limit 1`;
  if (row?.hash === null || row === undefined) return "";
  const [content] = await db<
    { bytes: Uint8Array }[]
  >`select bytes from quatilo.contents where hash = ${row.hash}`;
  if (content === undefined) return "";
  const text = new TextDecoder().decode(new Uint8Array(content.bytes));
  const found = text.match(/"error":\{"type":"[^"]*","message":"[^"]*"/);
  return found === null ? "" : `; the last attempt's ${found[0]}`;
}

/** Polls the step every 100 ms until it is open at `number`; the time it showed. */
async function visible(
  run: string,
  step: string,
  number: number,
): Promise<{ at: number; view: StepView }> {
  const deadline = Date.now() + 15 * 60_000;
  while (Date.now() < deadline) {
    const view = (await call(
      "GET",
      stepPath(run, step),
      "caio",
    )) as unknown as StepView;
    if (view.step.state === "failed")
      throw new Error(
        `the round of ${step} failed: ${JSON.stringify((view as { round?: unknown }).round)}${await lastError(run)}`,
      );
    if (view.step.state === "open" && (view.current?.number ?? 0) >= number)
      return { at: Date.now(), view };
    await Bun.sleep(100);
  }
  throw new Error(`${step} v${number} did not open within 15 minutes`);
}

/** Answers every input of the version as `caio`, such as the questions a round added. */
async function fillInputs(run: string, step: string, view: StepView) {
  for (const f of view.current?.fields ?? [])
    if (!f.readOnly)
      await call("PUT", `${stepPath(run, step)}/inputs/${f.name}`, "caio", {
        version: view.current?.number,
        value: f.component === "number" ? 1 : answer,
      });
}

type Turn = Readonly<{
  firstTokenS: number;
  wallS: number;
  reasoning: number | null;
  output: number | null;
  tools: readonly string[];
}>;

type Round = Readonly<{
  round: string;
  iteration: number;
  workItems: number;
  attempts: number;
  totalS: number;
  queueS: number | null;
  startS: number | null;
  sessionS: number | null;
  endS: number | null;
  recordS: number | null;
  visibleS: number | null;
  turns: readonly Turn[];
  requests: number | null;
  reasoning: number;
}>;

const seconds = (from: number | null, to: number | null) =>
  from === null || to === null ? null : (to - from) / 1000;

type EvidenceMessage = {
  type: string;
  time: { created: number; firstToken?: number; completed?: number };
  tokens?: { output?: number; reasoning?: number };
  content?: {
    type: string;
    name?: string;
    state?: { input?: { path?: string; command?: string } };
  }[];
};

/** Reads one round's work items, facts and evidence from the database. */
async function measure(
  sql: Sql,
  name: string,
  iteration: number,
  run: string,
  triggered: number,
  shown: number,
): Promise<Round> {
  const items = await sql<{ id: string; enqueued_at: Date }[]>`
    select id, enqueued_at from quatilo.work_items
    where flow_run = ${run} and enqueued_at >= ${new Date(triggered - 1000)}
    order by seq`;
  const last = items.at(-1);
  if (last === undefined) throw new Error(`no work item for ${name}`);
  const attempts = await sql<{ claimed_at: Date }[]>`
    select claimed_at from quatilo.work_attempts
    where item_id = ${last.id} order by attempt desc limit 1`;
  const allAttempts = await sql<{ n: number }[]>`
    select count(*)::int as n from quatilo.work_attempts
    where item_id in ${sql(items.map((i) => i.id))}`;
  const facts = await sql<
    { type: string; time: Date; payload: Record<string, unknown> }[]
  >`
    select type, time, payload from quatilo.facts
    where caused_by = ${last.id} order by order_number`;
  const at = (type: string): number | null => {
    const found = facts.filter((f) => f.type === type).at(-1);
    return found === undefined ? null : found.time.getTime();
  };
  const ended = facts.filter((f) => f.type === "run.attempt-ended").at(-1);
  const [recorded] = await sql<{ time: Date }[]>`
    select time from quatilo.facts
    where type = 'version.recorded' and flow_run = ${run} and time >= ${new Date(triggered - 1000)}
    order by order_number desc limit 1`;
  const hash = (
    ended?.payload as
      | { result?: { evidence?: { messages?: string } } }
      | undefined
  )?.result?.evidence?.messages;
  const [content] =
    hash === undefined
      ? []
      : await sql<
          { bytes: Uint8Array }[]
        >`select bytes from quatilo.contents where hash = ${hash}`;
  const messages: EvidenceMessage[] =
    content === undefined
      ? []
      : (
          JSON.parse(
            new TextDecoder().decode(new Uint8Array(content.bytes)),
          ) as {
            sessions: { messages: EvidenceMessage[] }[];
          }
        ).sessions.flatMap((s) => s.messages);
  if (evidenceOut !== undefined && content !== undefined) {
    mkdirSync(evidenceOut, { recursive: true });
    writeFileSync(
      join(evidenceOut, `${name}-${iteration}.json`),
      new Uint8Array(content.bytes),
    );
  }
  const answers = messages.filter((m) => m.type === "assistant");
  const turns: Turn[] = answers.map((m) => ({
    firstTokenS:
      ((m.time.firstToken ?? m.time.created) - m.time.created) / 1000,
    wallS: ((m.time.completed ?? m.time.created) - m.time.created) / 1000,
    reasoning: m.tokens?.reasoning ?? null,
    output: m.tokens?.output ?? null,
    tools: (m.content ?? [])
      .filter((c) => c.type === "tool")
      .map(
        (c) =>
          `${c.name}${c.state?.input?.path ? ` ${c.state.input.path}` : ""}`,
      ),
  }));
  const sent = at("run.instructions-sent");
  const lastDone = answers.at(-1)?.time.completed ?? null;
  return {
    round: name,
    iteration,
    workItems: items.length,
    attempts: allAttempts[0]?.n ?? 0,
    totalS: (shown - triggered) / 1000,
    queueS: seconds(
      last.enqueued_at.getTime(),
      attempts[0]?.claimed_at.getTime() ?? null,
    ),
    startS: seconds(attempts[0]?.claimed_at.getTime() ?? null, sent),
    sessionS: seconds(sent, lastDone),
    endS: seconds(lastDone, ended === undefined ? null : ended.time.getTime()),
    recordS: seconds(
      ended === undefined ? null : ended.time.getTime(),
      recorded?.time.getTime() ?? null,
    ),
    visibleS: seconds(recorded?.time.getTime() ?? null, shown),
    turns,
    requests: content === undefined ? null : answers.length,
    reasoning: turns.reduce((n, t) => n + (t.reasoning ?? 0), 0),
  };
}

const fmt = (n: number | null) => (n === null ? "?" : n.toFixed(1));

function print(r: Round) {
  console.log(
    `${r.round.padEnd(14)} #${r.iteration} total ${fmt(r.totalS)}s | queue ${fmt(r.queueS)} start ${fmt(r.startS)} session ${fmt(r.sessionS)} end ${fmt(r.endS)} record ${fmt(r.recordS)} visible ${fmt(r.visibleS)} | ${r.turns.length} turns, ${r.reasoning} reasoning tokens, ${r.attempts} attempts`,
  );
  for (const [i, t] of r.turns.entries())
    console.log(
      `    turn ${i + 1}: first token ${t.firstTokenS.toFixed(1)}s, wall ${t.wallS.toFixed(1)}s, reasoning ${t.reasoning ?? "?"}, output ${t.output ?? "?"}${t.tools.length > 0 ? `, ${t.tools.join("; ")}` : ""}`,
    );
}

const median = (values: readonly number[]): number => {
  const sorted = values.toSorted((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? (sorted[mid] as number)
    : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

/**
 * Every paid request the run made: the assistant messages of every attempt's
 * evidence, every round included, the ones not printed too; an attempt
 * without readable evidence is uncounted, never zero.
 */
async function paidRequests(sql: Sql) {
  const ended = await sql<
    { hash: string | null }[]
  >`select payload->'result'->'evidence'->>'messages' as hash from quatilo.facts where type = 'run.attempt-ended'`;
  let counted = 0;
  let uncounted = 0;
  for (const { hash } of ended) {
    const [content] =
      hash === null
        ? []
        : await sql<
            { bytes: Uint8Array }[]
          >`select bytes from quatilo.contents where hash = ${hash}`;
    if (content === undefined) {
      uncounted += 1;
      continue;
    }
    const evidence = JSON.parse(
      new TextDecoder().decode(new Uint8Array(content.bytes)),
    ) as { sessions: { messages: { type: string }[] }[] };
    counted += evidence.sessions
      .flatMap((s) => s.messages)
      .filter((m) => m.type === "assistant").length;
  }
  return { counted, uncounted, attempts: ended.length };
}

let paid: Awaited<ReturnType<typeof paidRequests>> | null = null;
const rounds: Round[] = [];
let failure: unknown = null;
try {
  const startedBy = Date.now() + 180_000;
  for (;;) {
    const status = await fetch(`${base}/catalog`).then(
      (r) => r.status,
      () => 0,
    );
    if (status === 401) break;
    if (up.exitCode !== null)
      throw new Error(
        `quatilo up did not start: ${await new Response(up.stderr).text()}`,
      );
    if (Date.now() > startedBy)
      throw new Error("quatilo up did not answer within three minutes");
    await Bun.sleep(500);
  }
  const state = JSON.parse(readFileSync(join(data, "state.json"), "utf8"));
  container = `quatilo-up-${state.id}`;
  db = postgres(
    `postgresql://quatilo:${state.passwords.superuser}@127.0.0.1:${state.databasePort}/quatilo`,
    { max: 1, onnotice: () => {} },
  );
  for (const person of ["caio", "bea"]) {
    const add = Bun.spawn(["bun", cli, "user", "add", person, "--data", data], {
      stdin: new TextEncoder().encode(`${password}\n`),
      stdout: "ignore",
      stderr: "inherit",
    });
    if ((await add.exited) !== 0) throw new Error(`user add ${person} failed`);
    const session = await fetch(`${base}/sessions`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: person, password }),
    }).then((r) => r.json() as Promise<{ token: string }>);
    tokens.set(person, session.token);
  }

  const last = ["frame", "frame-revision", "evidence", "decision"].findLast(
    (r) => wanted.has(r),
  );
  const record = async (
    name: string,
    iteration: number,
    run: string,
    triggered: number,
    shownAt: number,
  ) => {
    if (!wanted.has(name) || db === null) return;
    const r = await measure(db, name, iteration, run, triggered, shownAt);
    rounds.push(r);
    print(r);
  };
  const react = (
    run: string,
    step: string,
    person: string,
    version: number,
    reaction: string,
  ) =>
    call("POST", `${stepPath(run, step)}/reactions`, person, {
      version,
      reaction,
    });

  for (let iteration = 1; iteration <= iterations; iteration++) {
    const started = await call("POST", "/flow-runs", "caio", { flow: "idea" });
    const ideaRun = started.flowRun as string;
    const artifact = started.artifact as string;
    for (const [field, value] of Object.entries(register))
      await call(
        "PUT",
        `${stepPath(ideaRun, "register")}/inputs/${field}`,
        "caio",
        {
          version: 1,
          value,
        },
      );
    let triggered = Date.now();
    await react(ideaRun, "register", "caio", 1, "approve");
    let frame = await visible(ideaRun, "frame", 1);
    await record("frame", iteration, ideaRun, triggered, frame.at);
    if (last === "frame") continue;

    await fillInputs(ideaRun, "frame", frame.view);
    await call("POST", `${stepPath(ideaRun, "frame")}/comments`, "caio", {
      version: 1,
      field: "problem",
      text: comment,
    });
    triggered = Date.now();
    await react(ideaRun, "frame", "caio", 1, "request-revision");
    frame = await visible(ideaRun, "frame", 2);
    await record("frame-revision", iteration, ideaRun, triggered, frame.at);
    if (last === "frame-revision") continue;

    await fillInputs(ideaRun, "frame", frame.view);
    await react(
      ideaRun,
      "frame",
      "caio",
      frame.view.current?.number ?? 2,
      "approve",
    );
    triggered = Date.now();
    const bet = await call("POST", "/flow-runs", "caio", {
      flow: "bet",
      artifact,
    });
    const betRun = bet.flowRun as string;
    const evidence = await visible(betRun, "evidence", 1);
    await record("evidence", iteration, betRun, triggered, evidence.at);
    if (last === "evidence") continue;

    for (const [person, inputs] of Object.entries(observed)) {
      for (const [field, value] of Object.entries(inputs))
        await call(
          "PUT",
          `${stepPath(betRun, "evidence")}/inputs/${field}`,
          person,
          {
            version: 1,
            value,
          },
        );
      if (person === "bea") triggered = Date.now();
      await react(betRun, "evidence", person, 1, "approve");
    }
    const decision = await visible(betRun, "decision", 1);
    await record("decision", iteration, betRun, triggered, decision.at);
  }
} catch (error) {
  failure = error;
} finally {
  if (db !== null) paid = await paidRequests(db).catch(() => null);
  await db?.end({ timeout: 5 });
  if (up.exitCode === null) {
    up.kill("SIGINT");
    await up.exited;
  }
  if (container !== "") {
    spawnSync("docker", ["rm", "--force", container]);
    spawnSync("docker", ["volume", "rm", "--force", container]);
  }
  rmSync(data, { recursive: true, force: true });
}

const names = [...new Set(rounds.map((r) => r.round))];
console.log("\nmedians");
for (const name of names) {
  const of = rounds.filter((r) => r.round === name);
  const m = (pick: (r: Round) => number | null) =>
    fmt(median(of.map(pick).filter((v): v is number => v !== null)));
  console.log(
    `${name.padEnd(14)} n=${of.length} total ${m((r) => r.totalS)}s | queue ${m((r) => r.queueS)} start ${m((r) => r.startS)} session ${m((r) => r.sessionS)} end ${m((r) => r.endS)} record ${m((r) => r.recordS)} visible ${m((r) => r.visibleS)} | turns ${m((r) => r.turns.length)}, reasoning ${m((r) => r.reasoning)}`,
  );
}
console.log(
  paid === null
    ? "paid requests: uncounted, the database could not be read"
    : `paid requests: ${paid.counted} counted over ${paid.attempts} attempts of every round run, ${paid.uncounted} attempts uncounted`,
);
if (jsonOut !== undefined)
  writeFileSync(jsonOut, JSON.stringify(rounds, null, 2));
if (failure !== null) {
  console.error(failure);
  process.exit(1);
}

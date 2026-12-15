import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// The local step and result files on the real disk, through the same
// contract suite as the fake.

import { afterAll, afterEach, describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { type FactStore, postgresFactStore } from "@quatilo/fact-log";
import { allFacts } from "@quatilo/fact-log/testing";
import {
  enqueueWork,
  postgresWorkStore,
  type WorkStore,
} from "@quatilo/work-queue";
import { sessionRunItem } from "@quatilo/work-queue/testing";
import postgres, { type TransactionSql } from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import { createLocalWorkSource } from "../../src/adapters/local-work-source.ts";
import { createPostgresWorkSource } from "../../src/adapters/postgres-work-source.ts";
import { systemClock } from "../../src/adapters/system-clock.ts";
import { uuidIds } from "../../src/adapters/uuid-ids.ts";
import type { RunResult } from "../../src/domain/result.ts";
import {
  sampleStep,
  workSourceSuite,
} from "../../src/testing/work-source.contract.ts";
import { integrationFile } from "./setup.ts";

const file = integrationFile("work-source", { containers: false });
const made: string[] = [];
let counter = 0;
afterEach(() => {
  for (const path of made.splice(0))
    rmSync(path, { recursive: true, force: true });
});

workSourceSuite("local files", async ({ step }) => {
  counter += 1;
  const folder = join(file.folder(), `case-${counter}`);
  mkdirSync(folder, { recursive: true });
  made.push(folder);
  const stepFile = join(folder, "step.json");
  if (step !== null)
    writeFileSync(
      stepFile,
      JSON.stringify({ runId: "run-7f3a", attempt: 1, ...step }),
    );
  const out = join(folder, "result.json");
  return {
    source: createLocalWorkSource({ step: stepFile, out }),
    results: async () =>
      existsSync(out) ? [JSON.parse(readFileSync(out, "utf8"))] : [],
  };
});

test("local files: a step that is not JSON is reported, and an existing result file is kept", async () => {
  counter += 1;
  const folder = join(file.folder(), `case-${counter}`);
  mkdirSync(folder, { recursive: true });
  made.push(folder);
  const step = join(folder, "step.json");
  const out = join(folder, "result.json");
  writeFileSync(step, "{ not json");
  writeFileSync(out, "old result\n");
  const source = createLocalWorkSource({ step, out });
  const claim = await source.next(new AbortController().signal);
  if (claim === "cancelled") throw new Error("cancelled");
  expect(claim.step.kind).toBe("unreadable");
  expect(
    (
      await source.finish(claim, {
        runId: "run-7f3a",
        attempt: 1,
        outcome: "failed",
        diagnostic: "timeout",
        output: null,
        usage: null,
        evidence: null,
        durationMs: 1,
      })
    ).kind,
  ).toBe("exists");
  expect(readFileSync(out, "utf8")).toBe("old result\n");
  const missing = createLocalWorkSource({
    step,
    out: join(folder, "missing-folder", "result.json"),
  });
  expect(
    (
      await missing.finish(claim, {
        runId: "run-7f3a",
        attempt: 1,
        outcome: "failed",
        diagnostic: "timeout",
        output: null,
        usage: null,
        evidence: null,
        durationMs: 1,
      })
    ).kind,
  ).toBe("failed");
});

// The PostgreSQL queue (spec 005, FR-005 to FR-016, CI-003, SC-004): the same
// suite, then what only the queue does.
const sql = postgres(databaseUrl(), { max: 4, onnotice: () => {} });
afterAll(async () => {
  await sql.end({ timeout: 5 });
});

const reports: string[] = [];
const queueSource = (
  options: Readonly<{
    leaseMs?: number;
    attemptLimit?: number;
    work?: WorkStore<TransactionSql>;
    facts?: FactStore<TransactionSql>;
  }> = {},
) =>
  createPostgresWorkSource({
    work: options.work ?? postgresWorkStore(sql),
    facts: options.facts ?? postgresFactStore(sql),
    identity: { name: "runner-a", instance: "instance-1" },
    clock: systemClock,
    ids: uuidIds,
    leaseMs: options.leaseMs ?? 60_000,
    attemptLimit: options.attemptLimit ?? 3,
    pollMs: 50,
    report: (m) => {
      reports.push(m);
    },
  });

const enqueue = async (payload: Record<string, unknown>) => {
  const base = sessionRunItem();
  const event = { ...base, payload };
  const store = postgresWorkStore(sql);
  await store.transaction(async (tx) => ({
    commit: true,
    result: await enqueueWork(store, tx, [event]),
  }));
  return base.id as string;
};

const endedFacts = async () =>
  (await allFacts(postgresFactStore(sql)))
    .filter((fact) => fact.type === "run.attempt-ended")
    .map((fact) => fact.payload as Record<string, unknown>);

workSourceSuite("PostgreSQL queue", async ({ step }) => {
  await recreateDatabase(sql);
  if (step === null)
    await sql`insert into quatilo.work_items (id, type, version, time, producer,
      actor_kind, actor_id, flow_run, payload)
      values (gen_random_uuid(), 'session.run', 99, now(), 'studio', 'person',
        'ana', 'flow-run-7', '{}')`;
  else await enqueue(step);
  return {
    source: queueSource(),
    results: async () => (await endedFacts()).map((p) => p.result),
  };
});

const failedResult = (runId: string, attempt: number): RunResult => ({
  runId,
  attempt,
  outcome: "failed",
  diagnostic: "timeout",
  output: null,
  usage: null,
  evidence: null,
  durationMs: 1,
});
const never = () => new AbortController().signal;
const claimOf = async (source: ReturnType<typeof queueSource>) => {
  const claim = await source.next(never());
  if (claim === "cancelled") throw new Error("cancelled");
  return claim;
};

describe("work source: the PostgreSQL queue", () => {
  test("the claim builds the step request from the item: its id as runId, the attempt, the payload", async () => {
    await recreateDatabase(sql);
    const id = await enqueue(sampleStep());
    const claim = await claimOf(queueSource());
    expect(claim.item).toEqual({ id, attempt: 1, flowRun: "flow-run-7" });
    expect(claim.step).toEqual({
      kind: "read",
      raw: { runId: id, attempt: 1, ...sampleStep() },
    });
    expect(claim.lease?.leftMs).toBe(60_000);
  });

  test("next waits for work and is woken by an enqueue, and a cancel ends the wait", async () => {
    await recreateDatabase(sql);
    const source = queueSource();
    const stop = new AbortController();
    const waiting = source.next(stop.signal);
    await Bun.sleep(100);
    const id = await enqueue(sampleStep());
    const claim = await waiting;
    expect(claim !== "cancelled" && claim.item?.id).toBe(id);
    const idle = source.next(stop.signal);
    stop.abort();
    expect(await idle).toBe("cancelled");
  });

  test("each ended item has exactly one run.attempt-ended saying so; a failed attempt has its own", async () => {
    await recreateDatabase(sql);
    const id = await enqueue(sampleStep());
    const source = queueSource({ attemptLimit: 2 });
    const first = await claimOf(source);
    expect(await source.finish(first, failedResult(id, 1))).toEqual({
      kind: "written",
    });
    const second = await claimOf(source);
    expect(second.item?.attempt).toBe(2);
    expect(await source.finish(second, failedResult(id, 2))).toEqual({
      kind: "written",
    });
    const ended = await endedFacts();
    expect(ended.map((p) => [p.attempt, p.item])).toEqual([
      [1, "waiting"],
      [2, "given-up"],
    ]);
    const runnerA = { name: "runner-a", instance: "instance-1" };
    expect(ended[1]?.attempts).toEqual([
      { attempt: 1, ending: "failed", diagnostic: "timeout", holder: runnerA },
      { attempt: 2, ending: "failed", diagnostic: "timeout", holder: runnerA },
    ]);
    expect(ended.map((p) => p.holder)).toEqual([runnerA, runnerA]);
  });

  test("a request-invalid result gives the item up after one attempt; a timeout below the limit sends it back", async () => {
    await recreateDatabase(sql);
    const refused = await enqueue(sampleStep());
    const timedOut = await enqueue(sampleStep());
    const source = queueSource({ attemptLimit: 3 });
    const first = await claimOf(source);
    expect(first.item?.id).toBe(refused);
    expect(
      await source.finish(first, {
        ...failedResult(refused, 1),
        diagnostic: "request-invalid",
      }),
    ).toEqual({ kind: "written" });
    const second = await claimOf(source);
    expect(second.item?.id).toBe(timedOut);
    expect(await source.finish(second, failedResult(timedOut, 1))).toEqual({
      kind: "written",
    });
    const ended = await endedFacts();
    expect(ended.map((p) => [p.runId, p.attempt, p.item])).toEqual([
      [refused, 1, "given-up"],
      [timedOut, 1, "waiting"],
    ]);
    expect(ended[0]?.attempts).toEqual([
      {
        attempt: 1,
        ending: "failed",
        diagnostic: "request-invalid",
        holder: { name: "runner-a", instance: "instance-1" },
      },
    ]);
    const third = await claimOf(source);
    expect(third.item).toMatchObject({ id: timedOut, attempt: 2 });
    const rows =
      await sql`select id, state from quatilo.work_items order by seq`;
    expect(rows.map((r) => [r.id, r.state])).toEqual([
      [refused, "given-up"],
      [timedOut, "claimed"],
    ]);
  });

  test("an attempt whose lease ran out is recorded by the next claim, and its late finish is refused", async () => {
    await recreateDatabase(sql);
    const id = await enqueue(sampleStep());
    const short = queueSource({ leaseMs: 150 });
    const first = await claimOf(short);
    await Bun.sleep(250);
    const second = await claimOf(queueSource());
    expect(second.item?.attempt).toBe(2);
    expect(await short.finish(first, failedResult(id, 1))).toEqual({
      kind: "refused",
    });
    expect(
      (await endedFacts()).map((p) => [p.attempt, p.ending, p.item]),
    ).toEqual([[1, "lease-expired", "waiting"]]);
    expect((await short.renew(first)).kind).toBe("refused");
  });

  test("a finish whose fact cannot be written rolls back: neither the item's end nor the fact (SC-004)", async () => {
    await recreateDatabase(sql);
    const id = await enqueue(sampleStep());
    const real = postgresFactStore(sql);
    const source = queueSource({
      facts: {
        ...real,
        append: async () => {
          throw new Error("the fact log failed");
        },
      },
    });
    const claim = await claimOf(source);
    expect((await source.finish(claim, failedResult(id, 1))).kind).toBe(
      "failed",
    );
    expect(await endedFacts()).toEqual([]);
    const [row] = await sql`select state, attempt from quatilo.work_items`;
    expect(row).toMatchObject({ state: "claimed", attempt: 1 });
  });

  test("a finish committed whose answer was lost is retried: already, and exactly one fact (US1 scenario 6)", async () => {
    await recreateDatabase(sql);
    const id = await enqueue(sampleStep());
    const real = postgresWorkStore(sql);
    let lost = 0;
    const source = queueSource({
      work: {
        ...real,
        transaction: async (work) => {
          const result = await real.transaction(work);
          if ((result as { kind?: string }).kind === "written" && lost === 0) {
            lost += 1;
            throw Object.assign(new Error("the connection was lost"), {
              code: "CONNECTION_CLOSED",
            });
          }
          return result;
        },
      },
    });
    const claim = await claimOf(source);
    expect(await source.finish(claim, failedResult(id, 1))).toEqual({
      kind: "already",
    });
    expect(lost).toBe(1);
    expect(await endedFacts()).toHaveLength(1);
  });
});

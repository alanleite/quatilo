import { recreateDatabase } from "../../../../scripts/integration/test-reset.ts";
// Two Runners on one queue (spec 006, SC-002, CI-002, CI-003): two PostgreSQL
// work sources with their own identity. Every attempt records who claimed
// it, every fact names its recorder, and the fact that ends an attempt names
// who held it, also when the other Runner records that its lease ran out.
import { afterAll, beforeEach, expect, test } from "bun:test";
import { postgresFactStore } from "@quatilo/fact-log";
import { allFacts } from "@quatilo/fact-log/testing";
import { enqueueWork, postgresWorkStore } from "@quatilo/work-queue";
import { sessionRunItem } from "@quatilo/work-queue/testing";
import postgres from "postgres";
import { databaseUrl } from "../../../../scripts/database.ts";
import { createPostgresWorkSource } from "../../src/adapters/postgres-work-source.ts";
import { systemClock } from "../../src/adapters/system-clock.ts";
import { uuidIds } from "../../src/adapters/uuid-ids.ts";
import type { WorkClaim } from "../../src/domain/observed.ts";
import type { RunResult } from "../../src/domain/result.ts";
import { sampleStep } from "../../src/testing/work-source.contract.ts";
const sql = postgres(databaseUrl(), { max: 4, onnotice: () => {} });
afterAll(async () => {
  await sql.end({ timeout: 5 });
});
beforeEach(async () => {
  await recreateDatabase(sql);
});

const runnerA = { name: "runner-a", instance: "runner-a-instance" };
const runnerB = { name: "runner-b", instance: "runner-b-instance" };

const runner = (
  identity: typeof runnerA,
  options: Readonly<{ leaseMs?: number; attemptLimit?: number }> = {},
) =>
  createPostgresWorkSource({
    work: postgresWorkStore(sql),
    facts: postgresFactStore(sql),
    identity,
    clock: systemClock,
    ids: uuidIds,
    leaseMs: options.leaseMs ?? 60_000,
    attemptLimit: options.attemptLimit ?? 3,
    pollMs: 50,
    report: () => {},
  });

const enqueue = async (count: number): Promise<readonly string[]> => {
  const items = Array.from({ length: count }, () => ({
    ...sessionRunItem(),
    payload: sampleStep(),
  }));
  const store = postgresWorkStore(sql);
  await store.transaction(async (tx) => ({
    commit: true,
    result: await enqueueWork(store, tx, items),
  }));
  return items.map((i) => (i as Record<string, unknown>).id as string);
};

const claimOf = async (source: ReturnType<typeof runner>) => {
  const claim = await source.next(new AbortController().signal);
  if (claim === "cancelled") throw new Error("cancelled");
  return claim;
};

const result = (
  claim: WorkClaim,
  outcome: "succeeded" | "failed",
): RunResult => ({
  runId: claim.item?.id ?? "",
  attempt: claim.item?.attempt ?? 0,
  outcome,
  diagnostic: outcome === "failed" ? "timeout" : null,
  output: outcome === "succeeded" ? { files: [] } : null,
  usage: null,
  evidence: null,
  durationMs: 1,
});

type Fact = Readonly<{
  actor_id: string;
  caused_by: string;
  payload: Record<string, unknown>;
}>;

const attemptFacts = async (): Promise<readonly Fact[]> =>
  (await allFacts(postgresFactStore(sql)))
    .filter((f) => f.type === "run.attempt-ended")
    .map((f) => ({
      actor_id: (f.actor as { id: string }).id,
      caused_by: f.causedBy as string,
      payload: f.payload as Record<string, unknown>,
    }));

const claimers = async () =>
  (
    await sql<{ item_id: string; attempt: number; claimed_by: string }[]>`
      select item_id::text, attempt, claimed_by from quatilo.work_attempts`
  ).map((r) => [r.item_id, r.attempt, r.claimed_by] as const);

test("20 items taken in turns by two Runners: every attempt and every fact names the Runner that claimed it (SC-002, CI-002)", async () => {
  await enqueue(20);
  const sources = { "runner-a": runner(runnerA), "runner-b": runner(runnerB) };
  const claimedBy = new Map<string, string>();
  for (let i = 0; i < 20; i += 1) {
    const who = i % 2 === 0 ? "runner-a" : "runner-b";
    const claim = await claimOf(sources[who]);
    claimedBy.set(`${claim.item?.id}#${claim.item?.attempt}`, who);
    const outcome = i % 3 === 0 ? "failed" : "succeeded";
    expect(
      (await sources[who].finish(claim, result(claim, outcome))).kind,
    ).toBe("written");
  }
  // The failed ones come back; the other Runner takes them and succeeds.
  for (;;) {
    const waiting = await sql`select 1 from quatilo.work_items
      where state = 'waiting' limit 1`;
    if (waiting.length === 0) break;
    const claim = await claimOf(sources["runner-b"]);
    claimedBy.set(`${claim.item?.id}#${claim.item?.attempt}`, "runner-b");
    await sources["runner-b"].finish(claim, result(claim, "succeeded"));
  }

  const identities = { "runner-a": runnerA, "runner-b": runnerB } as const;
  const rows = await claimers();
  expect(rows.length).toBe(claimedBy.size);
  for (const [item, attempt, claimer] of rows) {
    const who = claimedBy.get(`${item}#${attempt}`) as "runner-a" | "runner-b";
    expect(claimer).toBe(`${who}/${identities[who].instance}`);
  }
  const facts = await attemptFacts();
  expect(facts.length).toBe(claimedBy.size);
  for (const fact of facts) {
    const who = claimedBy.get(`${fact.caused_by}#${fact.payload.attempt}`) as
      | "runner-a"
      | "runner-b";
    expect(fact.actor_id).toBe(`runner/${who}`);
    expect(fact.payload.holder).toEqual(identities[who]);
    if (fact.payload.item === "completed")
      for (const a of fact.payload.attempts as {
        attempt: number;
        holder: unknown;
      }[])
        expect(a.holder).toEqual(
          identities[
            claimedBy.get(`${fact.caused_by}#${a.attempt}`) as
              | "runner-a"
              | "runner-b"
          ],
        );
  }
  expect(new Set(facts.map((f) => f.actor_id))).toEqual(
    new Set(["runner/runner-a", "runner/runner-b"]),
  );
});

test("a lease that runs out on Runner-A is recorded by Runner-B, which names Runner-A as the holder, and a given-up item lists each attempt's holder (SC-002, CI-003)", async () => {
  const [id] = await enqueue(1);
  const shortRunnerA = runner(runnerA, { leaseMs: 150, attemptLimit: 2 });
  const shortRunnerB = runner(runnerB, { leaseMs: 150, attemptLimit: 2 });
  const first = await claimOf(shortRunnerA);
  await Bun.sleep(250);
  const second = await claimOf(shortRunnerB);
  expect(second.item).toMatchObject({ id, attempt: 2 });
  await Bun.sleep(250);
  // Runner-A claims next: attempt 2's lease ran out at the limit.
  const none = shortRunnerA.next(AbortSignal.timeout(400));
  expect(await none).toBe("cancelled");
  expect(first.item?.attempt).toBe(1);

  const facts = await attemptFacts();
  expect(
    facts.map((f) => [
      f.actor_id,
      f.payload.attempt,
      f.payload.ending,
      f.payload.item,
      f.payload.holder,
    ]),
  ).toEqual([
    ["runner/runner-b", 1, "lease-expired", "waiting", runnerA],
    ["runner/runner-a", 2, "lease-expired", "given-up", runnerB],
  ]);
  expect(facts[1]?.payload.attempts).toEqual([
    { attempt: 1, ending: "lease-expired", diagnostic: null, holder: runnerA },
    { attempt: 2, ending: "lease-expired", diagnostic: null, holder: runnerB },
  ]);
  expect(await claimers()).toEqual([
    [id, 1, `${runnerA.name}/${runnerA.instance}`],
    [id, 2, `${runnerB.name}/${runnerB.instance}`],
  ]);
});

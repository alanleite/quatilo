// The reader's logic with the fake store and the fake clock, with no
// infrastructure (US2, US3). The PostgreSQL adapter keeps its promises in the
// contract suite and the integration tests.
import { describe, expect, test } from "bun:test";
import { type CurrentEvent, readEvent } from "@quatilo/contracts";
import { createReader, type ReaderOptions } from "../../src/app/reader.ts";
import { writeFacts } from "../../src/app/write.ts";
import {
  isFactWriteRefused,
  isReaderStopped,
  type ReaderStopped,
} from "../../src/domain/errors.ts";
import type { Appended } from "../../src/domain/write.ts";
import { createFakeClock } from "../../src/testing/clock.fake.ts";
import {
  createFakeFactStore,
  type FakeFactStore,
  type FakeTx,
} from "../../src/testing/fact-store.fake.ts";
import { versionApproved } from "../../src/testing/fixtures.ts";

function setup() {
  const fake = createFakeFactStore();
  const time = createFakeClock();
  const reader = (
    name: string,
    options: Partial<ReaderOptions<CurrentEvent, FakeTx>> = {},
  ) =>
    createReader(fake.store, time.clock, {
      name,
      pollIntervalMs: 50,
      handle: async (fact, tx) => fake.record(tx, `${name}:${fact.id}`),
      ...options,
    });
  const write = (count: number): Promise<readonly Appended[]> =>
    fake.store.transaction(async (tx) => {
      const result = await writeFacts(
        fake.store,
        tx,
        Array.from({ length: count }, () => versionApproved()),
      );
      if (isFactWriteRefused(result)) throw new Error("unexpected refusal");
      return { commit: true, result };
    });
  return { fake, time, reader, write };
}

function handledBy(fake: FakeFactStore, name: string): string[] {
  return fake
    .records()
    .map(String)
    .filter((value) => value.startsWith(`${name}:`))
    .map((value) => value.slice(name.length + 1));
}

async function waitUntil(check: () => boolean, what = "condition") {
  const deadline = performance.now() + 2000;
  while (!check()) {
    if (performance.now() > deadline) throw new Error(`timed out: ${what}`);
    await Bun.sleep(1);
  }
}

async function stoppedBy(
  run: Promise<ReaderStopped | undefined>,
): Promise<ReaderStopped> {
  const outcome = await run;
  if (!isReaderStopped(outcome)) throw new Error("expected ReaderStopped");
  return outcome;
}

/** Runs a reader until its position reaches `order`, then stops it. */
async function readUpTo(
  fake: FakeFactStore,
  reader: ReturnType<ReturnType<typeof setup>["reader"]>,
  name: string,
  order: number,
) {
  const run = reader.run();
  await waitUntil(() => fake.positionOf(name) === order, `${name} at ${order}`);
  await reader.stop();
  await run;
}

describe("reading (US2)", () => {
  test("a historical refusal rolls back the trigger and is reported again on restart", async () => {
    const { fake, reader, write } = setup();
    await write(1);
    const refusal = {
      kind: "fact-read-refused" as const,
      fact: {
        order: 99,
        id: "historical",
        type: "version.approved",
        version: 1,
      },
      refusal: { category: "invalid-payload" as const, issues: [] },
    };
    for (let i = 0; i < 2; i += 1) {
      const stopped = await stoppedBy(
        reader("a", {
          async handle(_fact, tx) {
            fake.record(tx, "must roll back");
            return refusal;
          },
        }).run(),
      );
      expect(stopped.fact).toEqual(refusal.fact);
      expect(stopped.refusal?.category).toBe("invalid-payload");
      expect(fake.positionOf("a")).toBeNull();
      expect(fake.records()).toEqual([]);
    }
  });

  test("a new reader handles every fact from the first, in order (US2-1)", async () => {
    const { fake, reader, write } = setup();
    const facts = await write(5);
    await readUpTo(fake, reader("a"), "a", facts.at(-1)?.order as number);
    expect(handledBy(fake, "a")).toEqual(facts.map((fact) => fact.id));
  });

  test("after a restart it handles only later facts (US2-2)", async () => {
    const { fake, reader, write } = setup();
    const first = await write(3);
    await readUpTo(fake, reader("a"), "a", first.at(-1)?.order as number);
    const later = await write(2);
    await readUpTo(fake, reader("a"), "a", later.at(-1)?.order as number);
    expect(handledBy(fake, "a")).toEqual(
      [...first, ...later].map((fact) => fact.id),
    );
  });

  test("a failing handler stops the reader, once, with its work and the position rolled back (US2-3, CI-004)", async () => {
    const { fake, reader, write } = setup();
    const facts = await write(3);
    let calls = 0;
    const stopped = await stoppedBy(
      reader("a", {
        async handle(fact, tx) {
          fake.record(tx, `a:${fact.id}`);
          if (fact.id === facts[1]?.id) {
            calls += 1;
            throw new Error("handler broke");
          }
        },
      }).run(),
    );
    expect(stopped.reason).toBe("handler-failed");
    expect(stopped.fact.order).toBe(facts[1]?.order as number);
    expect((stopped.cause as Error).message).toBe("handler broke");
    expect(calls).toBe(1);
    expect(handledBy(fake, "a")).toEqual([facts[0]?.id as string]);
    expect(fake.positionOf("a")).toBe(facts[0]?.order as number);
  });

  test("a handler that swallows its own error and leaves the transaction unusable stops the reader (FR-016)", async () => {
    const { fake, write } = setup();
    const [fact] = await write(1);
    const store = {
      ...fake.store,
      movePosition: async () => {
        throw Object.assign(new Error("current transaction is aborted"), {
          code: "25P02",
        });
      },
    };
    const time = createFakeClock();
    const stopped = await stoppedBy(
      createReader(store, time.clock, {
        name: "a",
        handle: async () => {},
      }).run(),
    );
    expect(stopped.reason).toBe("handler-failed");
    expect(stopped.fact.order).toBe(fact?.order as number);
    expect((stopped.cause as { code?: string }).code).toBe("25P02");
    expect(fake.positionOf("a")).toBeNull();
  });

  test("a handler's own network error stops the reader (FR-016)", async () => {
    const { fake, reader, write } = setup();
    const [fact] = await write(1);
    let calls = 0;
    const stopped = await stoppedBy(
      reader("a", {
        async handle() {
          calls += 1;
          throw Object.assign(new Error("socket hang up"), {
            code: "FAKE_CONNECTION_LOST",
          });
        },
      }).run(),
    );
    expect(stopped.reason).toBe("handler-failed");
    expect(stopped.fact.order).toBe(fact?.order as number);
    expect(calls).toBe(1);
    expect(fake.positionOf("a")).toBeNull();
  });

  for (const point of ["at handler start", "after the handler, before commit"])
    test(`a connection lost ${point} is retried from the stored position (US2-8, SC-004)`, async () => {
      const { fake, time, reader, write } = setup();
      const facts = await write(3);
      const target = facts[1]?.id;
      let attempts = 0;
      const run = reader("a", {
        async handle(fact, tx) {
          if (fact.id === target) attempts += 1;
          const interrupt = fact.id === target && attempts === 1;
          if (interrupt && point === "at handler start") {
            fake.loseConnection(tx);
            await fake.store.nextFact(tx, 0);
          }
          fake.record(tx, `a:${fact.id}`);
          if (interrupt) fake.loseConnection(tx);
        },
      });
      const running = run.run();
      await waitUntil(() => time.sleeping() === 1, "the reconnect wait");
      expect(fake.positionOf("a")).toBe(facts[0]?.order as number);
      time.advance(50);
      await waitUntil(
        () => fake.positionOf("a") === facts.at(-1)?.order,
        "the last fact",
      );
      await run.stop();
      await running;
      expect(handledBy(fake, "a")).toEqual(facts.map((fact) => fact.id));
      expect(attempts).toBe(2);
    });

  test("a commit whose answer is lost does not handle its fact again (research R10)", async () => {
    const { fake, time, write } = setup();
    const facts = await write(3);
    let lostOnce = false;
    // The store commits, then the answer is lost: the reader cannot tell
    // that the fact was handled until it reads its position again.
    const store = {
      ...fake.store,
      transaction: async <T>(
        work: (tx: FakeTx) => Promise<Readonly<{ commit: boolean; result: T }>>,
      ) => {
        const result = await fake.store.transaction(work);
        if (!lostOnce && fake.positionOf("a") === facts[0]?.order) {
          lostOnce = true;
          throw Object.assign(new Error("lost"), {
            code: "FAKE_CONNECTION_LOST",
          });
        }
        return result;
      },
    };
    const reader = createReader(store, time.clock, {
      name: "a",
      pollIntervalMs: 50,
      handle: async (fact, tx) => fake.record(tx, `a:${fact.id}`),
    });
    const run = reader.run();
    await waitUntil(() => time.sleeping() === 1, "the reconnect wait");
    expect(lostOnce).toBe(true);
    time.advance(50);
    await waitUntil(
      () => fake.positionOf("a") === facts.at(-1)?.order,
      "the last fact",
    );
    await reader.stop();
    await run;
    expect(handledBy(fake, "a")).toEqual(facts.map((fact) => fact.id));
  });

  for (const [what, overrides, category] of [
    ["an unknown type", { type: "plan.rejected" }, "unknown-type"],
    ["an unknown version", { version: 2 }, "unknown-version"],
  ] as const)
    test(`${what} stops the reader before the fact (US2-4, CI-004)`, async () => {
      const { fake, reader, write } = setup();
      const [before] = await write(1);
      const raw = versionApproved(overrides);
      const order = fake.insertRaw(raw);
      await write(1);
      const stopped = await stoppedBy(reader("a").run());
      expect(stopped.reason).toBe("refused");
      expect(stopped.fact).toEqual({
        order,
        id: raw.id as string,
        type: raw.type as string,
        version: raw.version as number,
      });
      expect(stopped.refusal?.category).toBe(category);
      expect(handledBy(fake, "a")).toEqual([before?.id as string]);
      expect(fake.positionOf("a")).toBe(before?.order as number);
    });

  test("the handler receives the fact as validated and converted (US2-5)", async () => {
    const { fake, time, write } = setup();
    const [fact] = await write(1);
    const received: unknown[] = [];
    const reader = createReader(fake.store, time.clock, {
      name: "a",
      validate(input) {
        const result = readEvent(input);
        if (!result.ok) return result;
        return {
          ok: true,
          event: { ...result.event, payload: { converted: 1 } },
        };
      },
      async handle(event) {
        received.push(event);
      },
    });
    const run = reader.run();
    await waitUntil(() => received.length === 1);
    await reader.stop();
    await run;
    expect(received).toEqual([
      expect.objectContaining({
        id: fact?.id,
        order: fact?.order,
        payload: { converted: 1 },
      }),
    ]);
  });

  test("two reader names keep separate positions (US2-6)", async () => {
    const { fake, reader, write } = setup();
    const facts = await write(4);
    const last = facts.at(-1)?.order as number;
    await readUpTo(fake, reader("a"), "a", last);
    expect(fake.positionOf("b")).toBeNull();
    await readUpTo(fake, reader("b"), "b", last);
    const ids = facts.map((fact) => fact.id);
    expect(handledBy(fake, "a")).toEqual(ids);
    expect(handledBy(fake, "b")).toEqual(ids);
  });

  test("a second instance of the same reader waits and never handles the same fact (US2-7)", async () => {
    const { fake, reader, write } = setup();
    const facts = await write(2);
    const entered: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const handle = async (fact: CurrentEvent, tx: FakeTx) => {
      entered.push(fact.id);
      if (fact.id === facts[0]?.id) await held;
      fake.record(tx, `c:${fact.id}`);
    };
    const first = reader("c", { handle });
    const firstRun = first.run();
    await waitUntil(() => entered.length === 1, "instance 1 to hold fact 1");
    const second = reader("c", { handle });
    const secondRun = second.run();
    await Bun.sleep(20);
    expect(entered).toEqual([facts[0]?.id as string]);
    release();
    await waitUntil(() => fake.positionOf("c") === facts[1]?.order);
    await Promise.all([first.stop(), second.stop()]);
    await Promise.all([firstRun, secondRun]);
    expect(entered).toEqual(facts.map((fact) => fact.id));
    expect(handledBy(fake, "c")).toEqual(facts.map((fact) => fact.id));
  });

  test("an empty reader name is refused (FR-012)", () => {
    const { reader } = setup();
    expect(() => reader("")).toThrow("non-empty name");
  });

  test("a reader that stops no longer listens", async () => {
    const { fake, reader } = setup();
    fake.insertRaw(versionApproved({ type: "plan.rejected" }));
    await stoppedBy(reader("a").run());
    expect(fake.listeners()).toBe(0);
  });

  test("a lost connection on the first listen is retried (research R10)", async () => {
    const { fake, time, reader, write } = setup();
    const [fact] = await write(1);
    fake.failNextListen();
    const r = reader("a");
    const run = r.run();
    await waitUntil(() => time.sleeping() === 1, "the retry wait");
    expect(fake.listeners()).toBe(0);
    time.advance(50);
    await waitUntil(() => fake.positionOf("a") === fact?.order, "the fact");
    await r.stop();
    await run;
  });
});

describe("waking up (US3)", () => {
  test("an idle reader waits 1000 ms by default, or the configured interval (FR-017)", async () => {
    for (const [interval, expected] of [
      [undefined, 1000],
      [250, 250],
    ] as const) {
      const fake = createFakeFactStore();
      const time = createFakeClock();
      const reader = createReader(fake.store, time.clock, {
        name: "a",
        handle: async () => {},
        ...(interval === undefined ? {} : { pollIntervalMs: interval }),
      });
      const run = reader.run();
      await waitUntil(() => time.sleeping() === 1);
      expect(time.requested()).toEqual([expected]);
      await reader.stop();
      await run;
    }
  });

  test("a notification ends the wait at once (US3-1)", async () => {
    const { fake, time, reader, write } = setup();
    const r = reader("a", { pollIntervalMs: 60_000 });
    const run = r.run();
    await waitUntil(() => time.sleeping() === 1, "the reader to wait");
    const [fact] = await write(1);
    await waitUntil(() => fake.positionOf("a") === fact?.order, "the fact");
    await r.stop();
    await run;
  });

  test("a fact with no notification is found on the next poll (US3-2)", async () => {
    const { fake, time, reader } = setup();
    const r = reader("a", { pollIntervalMs: 500 });
    const run = r.run();
    await waitUntil(() => time.sleeping() === 1, "the reader to wait");
    const order = fake.insertRaw(versionApproved());
    await Bun.sleep(20);
    expect(fake.positionOf("a")).toBe(0);
    time.advance(500);
    await waitUntil(() => fake.positionOf("a") === order, "the fact");
    await r.stop();
    await run;
  });

  test("a notification with no new fact handles nothing and waits again (US3-4)", async () => {
    const { fake, time, reader, write } = setup();
    const [fact] = await write(1);
    const r = reader("a", { pollIntervalMs: 60_000 });
    const run = r.run();
    await waitUntil(() => time.sleeping() === 1, "the reader to wait");
    fake.wake();
    await waitUntil(() => time.requested().length === 2, "the next wait");
    expect(handledBy(fake, "a")).toEqual([fact?.id as string]);
    expect(fake.positionOf("a")).toBe(fact?.order as number);
    await r.stop();
    await run;
  });

  test("a notification during handling handles no fact twice", async () => {
    const { fake, time, reader, write } = setup();
    const facts = await write(3);
    const r = reader("a", {
      pollIntervalMs: 60_000,
      async handle(fact, tx) {
        fake.wake();
        fake.record(tx, `a:${fact.id}`);
      },
    });
    const run = r.run();
    await waitUntil(() => time.sleeping() === 1, "the reader to wait");
    await r.stop();
    await run;
    expect(handledBy(fake, "a")).toEqual(facts.map((fact) => fact.id));
  });

  test("stopping ends a wait at once", async () => {
    const { time, reader } = setup();
    const r = reader("a", { pollIntervalMs: 60_000 });
    const run = r.run();
    await waitUntil(() => time.sleeping() === 1);
    await r.stop();
    await run;
    expect(time.sleeping()).toBe(0);
  });
});

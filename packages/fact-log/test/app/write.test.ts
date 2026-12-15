import { describe, expect, test } from "bun:test";
import { writeFacts } from "../../src/app/write.ts";
import {
  type FactWriteRefused,
  isFactWriteRefused,
} from "../../src/domain/errors.ts";
import {
  createFakeFactStore,
  type FakeTx,
} from "../../src/testing/fact-store.fake.ts";
import { sessionRun, versionApproved } from "../../src/testing/fixtures.ts";

const commit = <T>(result: T) => ({ commit: true, result });

function refusalOf(result: unknown) {
  if (!isFactWriteRefused(result)) throw new Error("expected a refusal");
  return (result as FactWriteRefused).refusal;
}

describe("writing facts (US1)", () => {
  test("returns each id with its order number, in input order", async () => {
    const fake = createFakeFactStore();
    const events = [versionApproved(), versionApproved()];
    const written = await fake.store.transaction(async (tx) =>
      commit(await writeFacts(fake.store, tx, events)),
    );
    if (isFactWriteRefused(written)) throw new Error("expected facts");
    expect(written.map((fact) => fact.id)).toEqual(
      events.map((event) => event.id as string),
    );
    expect(fake.facts().map((fact) => fact.order)).toEqual(
      written.map((fact) => fact.order),
    );
  });

  test("an empty call reaches no store", async () => {
    const fake = createFakeFactStore();
    expect(
      await fake.store.transaction(async (tx) =>
        commit(await writeFacts(fake.store, tx, [])),
      ),
    ).toEqual([]);
    expect(fake.appends()).toBe(0);
  });

  test("a refused call returns the refusal and reaches no store (US1-5)", async () => {
    const fake = createFakeFactStore();
    const result = await fake.store.transaction(async (tx) =>
      commit(
        await writeFacts(fake.store, tx, [versionApproved(), sessionRun()]),
      ),
    );
    expect(refusalOf(result).category).toBe("not-a-fact");
    expect(fake.appends()).toBe(0);
    expect(fake.facts()).toEqual([]);
  });
});

describe("a refused call stores none of its facts; the caller decides on the rest (US1-6)", () => {
  test("even when the caller commits", async () => {
    const fake = createFakeFactStore();
    await fake.store.transaction(async (tx) =>
      commit(
        await writeFacts(fake.store, tx, [
          versionApproved(),
          versionApproved({ version: 9 }),
        ]),
      ),
    );
    expect(fake.facts()).toEqual([]);
  });

  test("an earlier call's facts are kept when the caller commits", async () => {
    const fake = createFakeFactStore();
    const accepted = versionApproved();
    await fake.store.transaction(async (tx: FakeTx) => {
      await writeFacts(fake.store, tx, [accepted]);
      refusalOf(
        await writeFacts(fake.store, tx, [versionApproved({ version: 9 })]),
      );
      return commit(undefined);
    });
    expect(fake.facts().map((fact) => fact.id)).toEqual([accepted.id]);
  });

  test("both calls' facts are gone when the caller rolls back on the refusal", async () => {
    const fake = createFakeFactStore();
    await fake.store.transaction(async (tx) => {
      await writeFacts(fake.store, tx, [versionApproved()]);
      const result = await writeFacts(fake.store, tx, [
        versionApproved({ version: 9 }),
      ]);
      return { commit: !isFactWriteRefused(result), result };
    });
    expect(fake.facts()).toEqual([]);
  });
});

describe("duplicates (US1-8)", () => {
  test("a stored id is refused as written by the caller, and nothing of the call is stored", async () => {
    const fake = createFakeFactStore();
    const event = versionApproved({ id: crypto.randomUUID().toUpperCase() });
    await fake.store.transaction(async (tx) =>
      commit(await writeFacts(fake.store, tx, [event])),
    );
    const fresh = versionApproved();
    const result = await fake.store.transaction(async (tx) => ({
      commit: false,
      result: await writeFacts(fake.store, tx, [
        fresh,
        { ...event, id: (event.id as string).toLowerCase() },
      ]),
    }));
    expect(refusalOf(result)).toEqual({
      category: "duplicate",
      id: (event.id as string).toLowerCase(),
      type: "version.approved",
    });
    expect(fake.facts().map((fact) => fact.id)).toEqual([
      (event.id as string).toLowerCase(),
    ]);
  });
});

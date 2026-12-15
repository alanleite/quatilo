import { describe, expect, test } from "bun:test";
import { readTable, readTables } from "../../src/app/read-tables.ts";
import { hidden } from "../../src/domain/mask.ts";
import type { DevDatabase } from "../../src/ports.ts";
import { createFakeDevDatabase } from "../../src/testing/dev-database.fake.ts";
import { standardSeed } from "../../src/testing/seed.ts";

/** The fake, counting how often a table page is read. */
const counted = (db: DevDatabase) => {
  const calls = { table: 0 };
  return {
    calls,
    db: {
      ...db,
      table: (query: Parameters<DevDatabase["table"]>[0]) => {
        calls.table += 1;
        return db.table(query);
      },
    } satisfies DevDatabase,
  };
};

describe("readTable", () => {
  test("refuses a name no table can have without reading", async () => {
    const { db, calls } = counted(createFakeDevDatabase(standardSeed));
    const read = await readTable({ db })("facts; drop table facts", null, null);
    expect(read.ok).toBe(false);
    expect(read.ok ? null : read.problem.kind).toBe("error");
    expect(calls.table).toBe(0);
  });

  test("answers an unknown table with a missing-table problem", async () => {
    const { db, calls } = counted(createFakeDevDatabase(standardSeed));
    const read = await readTable({ db })("no_such_table", "0", "");
    expect(read.ok ? null : read.problem).toEqual({
      kind: "missing-table",
      code: null,
      message: "the schema has no table no_such_table",
    });
    expect(calls.table).toBe(1);
  });

  test("masks a page's values by column name and text", async () => {
    const [first, ...rest] = standardSeed.facts;
    if (!first) throw new Error("seed changed");
    const seed = {
      ...standardSeed,
      facts: [
        {
          ...first,
          payload: { password: "hunter2", note: "token=abcd1234efgh" },
        },
        ...rest,
      ],
    };
    const read = await readTable({ db: createFakeDevDatabase(seed) })(
      "facts",
      null,
      null,
    );
    if (!read.ok) throw new Error("expected a page");
    const oldest = read.data.rows.at(-1);
    expect(oldest?.payload).toEqual({
      password: hidden,
      note: `token=${hidden}`,
    });
  });

  test("lists the tables through the port", async () => {
    const read = await readTables({
      db: createFakeDevDatabase(standardSeed),
    })();
    expect(read.ok && read.data.map((table) => table.name)).toContain("facts");
  });
});

import { describe, expect, test } from "bun:test";
import { hidden } from "../../src/domain/mask.ts";
import {
  likePattern,
  maskedTablePage,
  maxTableOffset,
  maxTableSearch,
  orderColumnsOf,
  searchableColumns,
  searchPlanOf,
  sortColumnsOf,
  type TableColumn,
  tableQueryOf,
} from "../../src/domain/tables.ts";

const column = (
  name: string,
  flags: Partial<Pick<TableColumn, "key" | "identity">> = {},
): TableColumn => ({
  name,
  type: "text",
  key: flags.key ?? false,
  identity: flags.identity ?? false,
});

describe("tables", () => {
  test("a query takes a table name, a bounded offset and a trimmed search", () => {
    expect(tableQueryOf("work_items", "200", "  run  ")).toEqual({
      ok: true,
      data: { name: "work_items", offset: 200, search: "run" },
    });
    expect(tableQueryOf("facts", "-5", null)).toEqual({
      ok: true,
      data: { name: "facts", offset: 0, search: "" },
    });
    const far = tableQueryOf("facts", "999999999999", "x".repeat(500));
    expect(far.ok && far.data.offset).toBe(maxTableOffset);
    expect(far.ok && far.data.search.length).toBe(maxTableSearch);
    expect(tableQueryOf("facts", "two", null).ok && "parsed").toBe("parsed");
  });

  test("refuses a name no table can have, before any read", () => {
    for (const name of [
      null,
      "",
      "Facts",
      "facts; drop",
      'a"b',
      "quatilo.facts",
      "x".repeat(64),
    ])
      expect(tableQueryOf(name, null, null).ok).toBe(false);
  });

  test("orders by identity columns, else a time a row was written, else the primary key", () => {
    expect(
      orderColumnsOf([
        column("id", { key: true }),
        column("seq", { identity: true }),
      ]),
    ).toEqual(["seq"]);
    expect(
      orderColumnsOf([
        column("id", { key: true }),
        column("time"),
        column("created_at"),
      ]),
    ).toEqual(["created_at"]);
    expect(
      orderColumnsOf([
        column("flow_run", { key: true }),
        column("step_index", { key: true }),
      ]),
    ).toEqual(["flow_run", "step_index"]);
    expect(orderColumnsOf([column("value")])).toEqual([]);
  });

  test("sorts by the order columns, then the primary key's others, so ties keep their place", () => {
    expect(
      sortColumnsOf([
        column("flow_run", { key: true }),
        column("step_index", { key: true }),
        column("created_at"),
      ]),
    ).toEqual(["created_at", "flow_run", "step_index"]);
    expect(
      sortColumnsOf([
        column("id", { key: true }),
        column("seq", { identity: true }),
      ]),
    ).toEqual(["seq", "id"]);
    expect(sortColumnsOf([column("hash", { key: true })])).toEqual(["hash"]);
  });

  test("never searches binary or JSON columns or those the page masks by name", () => {
    expect(
      searchableColumns([
        column("username"),
        { ...column("bytes"), type: "bytea" },
        { ...column("payload"), type: "jsonb" },
        { ...column("flow"), type: "json" },
        column("password_hash"),
        column("token_hash"),
        column("note"),
      ]).map((each) => each.name),
    ).toEqual(["username", "note"]);
  });

  test("a search keeps every row without words, none when no column can be searched, else the matches", () => {
    const columns = [column("username"), { ...column("bytes"), type: "bytea" }];
    expect(searchPlanOf(columns, "")).toEqual({ kind: "all" });
    expect(searchPlanOf(columns, "ana")).toEqual({
      kind: "match",
      columns: [column("username")],
    });
    expect(
      searchPlanOf(
        [{ ...column("bytes"), type: "bytea" }, column("secret")],
        "x",
      ),
    ).toEqual({ kind: "none" });
  });

  test("masks values by column name and by their text", () => {
    const page = maskedTablePage({
      name: "accounts",
      columns: [column("username"), column("password_hash"), column("note")],
      order: [],
      rows: [
        {
          username: "alan",
          password_hash: "$argon2id$v=19$abc",
          note: "token=ghp_abcdefghijklmnopqrstuvwxyz",
        },
      ],
      total: 1,
      offset: 0,
      limit: 100,
    });
    expect(page.rows[0]?.username).toBe("alan");
    expect(page.rows[0]?.password_hash).toBe(hidden);
    expect(String(page.rows[0]?.note)).not.toContain("ghp_abcdefghijkl");
  });

  test("takes the search's wildcards literally", () => {
    expect(likePattern("50%_off\\")).toBe("%50\\%\\_off\\\\%");
  });
});

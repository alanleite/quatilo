// Any table of the schema, read as it is stored: the list of tables with their
// sizes, and a page of one table's newest rows, for a person who wants to see
// what the purpose-built views do not show. Values are masked before they
// leave the server.
import { isSecretName, mask } from "./mask.ts";
import { failed, ok, type Problem, type Read } from "./rows.ts";

export type TableInfo = Readonly<{
  name: string;
  /** Rows counted now, or null when the count could not be read. */
  rows: number | null;
  /** Bytes on disk with indexes, as PostgreSQL reports them. */
  bytes: number;
  /** Why the rows could not be counted, such as a missing permission. */
  problem: Problem | null;
}>;

export type TableColumn = Readonly<{
  name: string;
  type: string;
  /** Part of the primary key. */
  key: boolean;
  /** Numbered by the database as rows arrive (an identity column). */
  identity: boolean;
}>;

export type TableQuery = Readonly<{
  name: string;
  offset: number;
  /** Words a row must contain in any column except binary ones; "" for all. */
  search: string;
}>;

export type TablePage = Readonly<{
  name: string;
  columns: readonly TableColumn[];
  /** Each row by column name; a binary column holds its size in bytes. */
  rows: readonly Readonly<Record<string, unknown>>[];
  /** The columns that order the rows, newest first; empty when none can. */
  order: readonly string[];
  /** Rows that match the search. */
  total: number;
  offset: number;
  limit: number;
}>;

export const tablePageLimit = 100;
export const maxTableOffset = 1_000_000;
export const maxTableSearch = 200;

const tableName = /^[a-z_][a-z0-9_]{0,62}$/;

/** Columns that say when a row was written, in the order they are preferred. */
const timeColumns = [
  "created_at",
  "enqueued_at",
  "started_at",
  "recorded_at",
  "saved_at",
  "claimed_at",
  "time",
];

/**
 * What orders a table newest first: its identity columns, which number rows
 * as they arrive; else the first column that says when a row was written;
 * else its primary key.
 */
export function orderColumnsOf(
  columns: readonly TableColumn[],
): readonly string[] {
  const identity = columns.filter((column) => column.identity);
  if (identity.length > 0) return identity.map((column) => column.name);
  const time = timeColumns.find((name) =>
    columns.some((column) => column.name === name),
  );
  if (time !== undefined) return [time];
  return columns.filter((column) => column.key).map((column) => column.name);
}

/**
 * The columns a page is sorted by, newest first: the order columns, then the
 * primary key's other columns, so rows that tie keep one place across pages.
 */
export function sortColumnsOf(
  columns: readonly TableColumn[],
): readonly string[] {
  const order = orderColumnsOf(columns);
  return [
    ...order,
    ...columns
      .filter((column) => column.key && !order.includes(column.name))
      .map((column) => column.name),
  ];
}

/**
 * The columns a search reads: plain columns only, never binary or JSON ones,
 * whose keys can hold secrets the page masks, nor those whose name says
 * secret.
 */
export const searchableColumns = (
  columns: readonly TableColumn[],
): readonly TableColumn[] =>
  columns.filter(
    (column) =>
      !["bytea", "json", "jsonb"].includes(column.type) &&
      !isSecretName(column.name),
  );

export type SearchPlan =
  | Readonly<{ kind: "all" }>
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "match"; columns: readonly TableColumn[] }>;

/** What a search keeps: every row when there are no words, none when no column can be searched, else the rows that match. */
export function searchPlanOf(
  columns: readonly TableColumn[],
  search: string,
): SearchPlan {
  if (search === "") return { kind: "all" };
  const searched = searchableColumns(columns);
  return searched.length === 0
    ? { kind: "none" }
    : { kind: "match", columns: searched };
}

/** The query from request parameters, or a problem for a name no table can have. */
export function tableQueryOf(
  name: string | null,
  offset: string | null,
  search: string | null,
): Read<TableQuery> {
  if (name === null || !tableName.test(name))
    return failed({
      kind: "error",
      code: null,
      message: "not a table name: lowercase letters, digits and underscores",
    });
  const asked = Number.parseInt(offset ?? "", 10);
  return ok({
    name,
    offset: Number.isFinite(asked)
      ? Math.min(Math.max(asked, 0), maxTableOffset)
      : 0,
    search: (search ?? "").trim().slice(0, maxTableSearch),
  });
}

/** The page with every value masked by its column name and its text. */
export function maskedTablePage(page: TablePage): TablePage {
  return {
    ...page,
    rows: page.rows.map(
      (row) =>
        Object.fromEntries(
          Object.entries(row).map(([column, value]) => [
            column,
            mask(value, column),
          ]),
        ) as Readonly<Record<string, unknown>>,
    ),
  };
}

/** The `LIKE` pattern of a search, its wildcards taken literally. */
export const likePattern = (search: string): string =>
  `%${search.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

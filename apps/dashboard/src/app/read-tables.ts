import { maskText } from "../domain/mask.ts";
import { failed, ok, type Read } from "../domain/rows.ts";
import {
  maskedTablePage,
  type TableInfo,
  type TablePage,
  tableQueryOf,
} from "../domain/tables.ts";
import type { DevDatabase } from "../ports.ts";

/** Every table of the schema with its rows and size. */
export const readTables =
  (ports: Readonly<{ db: DevDatabase }>) =>
  (): Promise<Read<readonly TableInfo[]>> =>
    ports.db.tables();

/**
 * A page of one table from request parameters, masked; a name no table can
 * have is refused without asking the database, and an unknown table is a
 * problem too.
 */
export const readTable =
  (ports: Readonly<{ db: DevDatabase }>) =>
  async (
    name: string | null,
    offset: string | null,
    search: string | null,
  ): Promise<Read<TablePage>> => {
    const query = tableQueryOf(name, offset, search);
    if (!query.ok) return query;
    const read = await ports.db.table(query.data);
    if (!read.ok) return read;
    if (read.data === null)
      return failed({
        kind: "missing-table",
        code: null,
        message: maskText(`the schema has no table ${query.data.name}`),
      });
    return ok(maskedTablePage(read.data));
  };

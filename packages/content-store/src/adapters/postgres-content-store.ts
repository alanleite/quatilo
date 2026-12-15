// The content store in PostgreSQL, one row per hash in quatilo.contents
// (spec 005, FR-017; spec 007, research R8). A write inserts in one
// transaction, so a hash never holds partial content; a read checks the
// bytes against the hash.
import type { Sql, TransactionSql } from "postgres";
import { isContentHash } from "../domain/content.ts";
import type { ContentStore, TransactionalContentWrite } from "../ports.ts";

const sha256 = (bytes: Uint8Array): string =>
  `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;

export const writeContentInTransaction: TransactionalContentWrite<
  TransactionSql
> = async (tx, bytes) => {
  const hash = sha256(bytes);
  await tx`insert into quatilo.contents (hash, bytes, size)
    values (${hash}, ${Buffer.from(bytes)}, ${bytes.byteLength})
    on conflict (hash) do nothing`;
  return hash;
};

const reasonOf = (error: unknown): string => {
  const message = (error as { message?: unknown } | null)?.message;
  return typeof message === "string" ? message : String(error);
};

export function createPostgresContentStore(
  sql: Sql,
  options: Readonly<{
    /** Called after the insert and before the commit; a test throws here to interrupt a write. */
    beforeCommit?: () => Promise<void> | void;
  }> = {},
): ContentStore {
  return {
    async read(hash) {
      if (!isContentHash(hash)) return { kind: "missing" };
      try {
        const [row] = await sql<{ bytes: Uint8Array }[]>`
          select bytes from quatilo.contents where hash = ${hash}`;
        if (row === undefined) return { kind: "missing" };
        const bytes = new Uint8Array(row.bytes);
        return sha256(bytes) === hash
          ? { kind: "found", bytes }
          : { kind: "mismatch" };
      } catch (error) {
        return { kind: "failed", reason: reasonOf(error) };
      }
    },

    async write(bytes) {
      const hash = sha256(bytes);
      try {
        await sql.begin(async (tx) => {
          await writeContentInTransaction(tx, bytes);
          await options.beforeCommit?.();
        });
        return { kind: "written", hash };
      } catch (error) {
        return { kind: "failed", reason: reasonOf(error) };
      }
    },

    async missing(hashes) {
      const wellFormed = hashes.filter(isContentHash);
      const stored = new Set(
        wellFormed.length === 0
          ? []
          : (
              await sql<{ hash: string }[]>`
                select hash from quatilo.contents
                where hash = any(${wellFormed as string[]})`
            ).map((row) => row.hash),
      );
      return hashes.filter((hash) => !stored.has(hash));
    },
  };
}

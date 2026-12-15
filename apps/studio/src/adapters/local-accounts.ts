// Authentication through local accounts: a free username and a password
// kept only as an argon2id hash (docs/architecture/studio.md, "The first
// adapters"; specs/007-studio/research.md R4).
import type { Sql } from "postgres";
import type { Authentication } from "../ports.ts";

/** Verified for an unknown username, so both answers take about as long. */
let dummyHash: Promise<string> | null = null;

export function createLocalAccounts(sql: Sql): Authentication {
  return {
    async verify(username, password) {
      const [row] = await sql<{ password_hash: string }[]>`
        select password_hash from quatilo.accounts where username = ${username}`;
      if (row === undefined) {
        dummyHash ??= Bun.password.hash("not a password", {
          algorithm: "argon2id",
        });
        await Bun.password.verify(password, await dummyHash);
        return false;
      }
      return Bun.password.verify(password, row.password_hash);
    },
    async addAccount(username, password, createdAt) {
      const hash = await Bun.password.hash(password, { algorithm: "argon2id" });
      const rows =
        await sql`insert into quatilo.accounts (username, password_hash, created_at)
        values (${username}, ${hash}, ${createdAt})
        on conflict (username) do nothing returning username`;
      return rows.length === 1 ? "created" : "exists";
    },
    async addFirstAccount(username, password, createdAt) {
      const hash = await Bun.password.hash(password, { algorithm: "argon2id" });
      // The lock makes "no account yet" and the insert one decision, so two
      // first accounts cannot both be created.
      const rows = await sql.begin(async (tx) => {
        await tx`lock table quatilo.accounts in share row exclusive mode`;
        return tx`insert into quatilo.accounts (username, password_hash, created_at)
          select ${username}, ${hash}, ${createdAt}
          where not exists (select 1 from quatilo.accounts)
          returning username`;
      });
      return rows.length === 1 ? "created" : "accounts-exist";
    },
    async setPassword(username, password) {
      const hash = await Bun.password.hash(password, { algorithm: "argon2id" });
      const rows = await sql`update quatilo.accounts set password_hash = ${hash}
        where username = ${username} returning username`;
      return rows.length === 1 ? "changed" : "unknown";
    },
  };
}

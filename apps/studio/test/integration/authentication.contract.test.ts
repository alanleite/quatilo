// Local accounts on PostgreSQL pass the same contract as the fake, as
// Studio's database user, and keep only a hash.
import { expect, test } from "bun:test";
import { createLocalAccounts } from "../../src/adapters/local-accounts.ts";
import { authenticationContract } from "../../src/testing/authentication.contract.ts";
import { admin, pool, recreate, urlAs } from "./setup.ts";

const studio = pool(urlAs("studio"));
const inspect = admin();

authenticationContract("local accounts", async () => {
  await recreate();
  return createLocalAccounts(studio);
});

test("the stored value is an argon2id hash, never the password", async () => {
  await recreate();
  await createLocalAccounts(studio).addAccount(
    "ana",
    "a-long-password",
    "2026-12-08T12:00:00.000Z",
  );
  const [row] = await inspect<{ password_hash: string }[]>`
    select password_hash from quatilo.accounts where username = 'ana'`;
  expect(row?.password_hash).toStartWith("$argon2id$");
  expect(row?.password_hash).not.toContain("a-long-password");
});

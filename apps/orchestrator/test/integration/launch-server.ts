import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { serve } from "../../src/main.ts";

const workspace = process.argv[2];
if (!workspace || !process.env.DATABASE_URL)
  throw new Error("missing disposable launch fixture");
const sql = postgres(process.env.DATABASE_URL, { max: 6, onnotice: () => {} });
try {
  process.exitCode = await serve(workspace, sql, {
    now: () => readFileSync(join(workspace, "launch-test-clock"), "utf8"),
  });
} finally {
  await sql.end({ timeout: 5 });
}

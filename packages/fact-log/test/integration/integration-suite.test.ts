// The integration suite fails, never skips, when the database cannot be
// reached (SC-008, FR-020). Runs without a database.
import { expect, test } from "bun:test";
import { join } from "node:path";

const root = join(import.meta.dir, "../../../..");

test("the integration suite fails and names an unreachable database", () => {
  const result = Bun.spawnSync(
    [
      "bun",
      "--no-env-file",
      "test",
      "packages/fact-log/test/integration/schema.test.ts",
    ],
    {
      cwd: root,
      env: {
        ...process.env,
        DATABASE_URL: "postgresql://quatilo:quatilo@127.0.0.1:1/quatilo",
      },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const output = `${result.stdout.toString()}${result.stderr.toString()}`;
  expect(result.exitCode).not.toBe(0);
  expect(output).toContain("Cannot reach the database at 127.0.0.1:1/quatilo");
  expect(output).not.toMatch(/\d+ skip/);
}, 30_000);

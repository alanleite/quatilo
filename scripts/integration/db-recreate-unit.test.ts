import { afterAll, describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describeTarget } from "../database.ts";
import { checkSchemaFiles, schemaFiles } from "../db-prepare.ts";

const root = join(import.meta.dir, "../..");
const scratch = mkdtempSync(join(tmpdir(), "db-recreate-"));

afterAll(() => rmSync(scratch, { recursive: true, force: true }));

describe("the order of schema files (SC-007)", () => {
  test("the fact log is the first package with SQL", () => {
    expect(schemaFiles[0]).toBe("packages/fact-log/sql/schema.sql");
  });

  test("the repository's SQL files match the order", () => {
    expect(checkSchemaFiles()).toEqual([]);
  });

  test("an unlisted file and a missing listed file are named", () => {
    mkdirSync(join(scratch, "packages/x/sql"), { recursive: true });
    writeFileSync(join(scratch, "packages/x/sql/extra.sql"), "select 1;\n");
    expect(checkSchemaFiles(scratch, ["packages/y/sql/missing.sql"])).toEqual([
      "packages/x/sql/extra.sql is not listed in schemaFiles",
      "packages/y/sql/missing.sql is listed in schemaFiles but does not exist",
    ]);
  });
});

describe("describeTarget", () => {
  test("names host, port and database, never the user or password", () => {
    expect(
      describeTarget("postgresql://quatilo:secret@127.0.0.1:55432/quatilo"),
    ).toBe("127.0.0.1:55432/quatilo");
    expect(describeTarget("postgresql://u:p@db/quatilo")).toBe(
      "db:5432/quatilo",
    );
  });
});

/** Runs the command without loading `.env`, so the given DATABASE_URL wins. */
function recreate(databaseUrl: string) {
  const result = Bun.spawnSync(
    ["bun", "--no-env-file", "scripts/db-prepare.ts"],
    {
      cwd: root,
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  return {
    exitCode: result.exitCode,
    output: `${result.stdout.toString()}${result.stderr.toString()}`,
  };
}

describe("the command fails clearly (US4-4)", () => {
  test("without DATABASE_URL", () => {
    const { exitCode, output } = recreate("");
    expect(exitCode).toBe(1);
    expect(output.trim()).toBe(
      "Cannot prepare the database: DATABASE_URL is not set; copy .env.example to .env or export it",
    );
  });

  test("with an unreachable database, without printing the password", () => {
    const { exitCode, output } = recreate(
      "postgresql://quatilo:secret@127.0.0.1:1/quatilo",
    );
    expect(exitCode).toBe(1);
    expect(output).toStartWith("Cannot prepare the database: ");
    expect(output).not.toContain("secret");
  });
});

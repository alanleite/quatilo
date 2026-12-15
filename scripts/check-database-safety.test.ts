import { expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { inspect, violations } from "./check-database-safety.ts";

test("destructive SQL is refused without rejecting the fact protection trigger", () => {
  for (const sql of [
    "drop schema x cascade",
    "DROP\nDATABASE x",
    "truncate table x",
    "TRUNCATE x",
    'const flag = "--"; sql.unsafe("DROP SCHEMA quatilo")',
    "DROP/**/SCHEMA quatilo",
    'sql.unsafe(`create table "${name}" (id int)`)',
  ])
    expect(violations(sql)).toBe(true);
  expect(
    violations("create trigger protect before truncate on quatilo.facts"),
  ).toBe(false);
});

test("a planted destructive product file and a test helper import fail the check", () => {
  const root = mkdtempSync(join(tmpdir(), "quatilo-safety-"));
  try {
    for (const dir of ["apps", "packages", "scripts/integration"])
      mkdirSync(join(root, dir), { recursive: true });
    const file = join(root, "apps/product.ts");
    writeFileSync(file, 'const sql = "DROP SCHEMA quatilo CASCADE";');
    expect(inspect(root)).toContain("apps/product.ts");
    writeFileSync(
      file,
      'import { reset } from "../scripts/integration/test-reset.ts";',
    );
    expect(inspect(root)).toContain("apps/product.ts");
    writeFileSync(file, 'const sql = "select 1";');
    expect(inspect(root)).toEqual([]);
    for (const extension of ["tsx", "mjs"]) {
      const other = join(root, `apps/product.${extension}`);
      writeFileSync(other, 'const sql = "DROP SCHEMA quatilo";');
      expect(inspect(root)).toContain(`apps/product.${extension}`);
      writeFileSync(other, 'import "../scripts/integration/test-reset.ts";');
      expect(inspect(root)).toContain(`apps/product.${extension}`);
      rmSync(other);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

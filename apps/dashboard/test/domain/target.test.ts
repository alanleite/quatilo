import { expect, test } from "bun:test";
import { databaseTarget, titledPage } from "../../src/domain/target.ts";

test("the target names host, port and database, never the credentials", () => {
  expect(
    databaseTarget(
      "postgresql://example:example-password@db.example.invalid:5432/example_db",
    ),
  ).toBe("db.example.invalid:5432/example_db");
  expect(databaseTarget("postgresql://u:p@localhost/db")).toBe(
    "localhost:5432/db",
  );
  expect(databaseTarget("not a url")).toBe("an invalid database URL");
});

test("the page shows the target escaped", () => {
  expect(
    titledPage("<h1>{{target}}</h1><title>{{target}}</title>", "h:1/<x>"),
  ).toBe("<h1>h:1/&lt;x&gt;</h1><title>h:1/&lt;x&gt;</title>");
});

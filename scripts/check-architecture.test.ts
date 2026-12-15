import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  checkArchitecture,
  importsOf,
  kebab,
  portsOf,
  type RuleId,
  readTree,
  rules,
  type Tree,
} from "./check-architecture.ts";

const root = join(import.meta.dir, "..");

test("fact log tables are not accessed by another workspace", () => {
  for (const query of [
    "select * from quatilo.facts",
    'select * from "quatilo"."reader_positions"',
    "insert into facts (id) values (1)",
    "alter table quatilo.facts add column x text",
    "select * from another_table, quatilo.facts",
  ]) {
    const tree = {
      ...valid,
      "apps/studio/src/adapters/sql.ts": `export const query = \`${query}\`;`,
    };
    expect(
      checkArchitecture(tree).some((v) => v.rule === "fact-log-tables"),
    ).toBe(true);
  }
});

const manifest = (content: object) => `${JSON.stringify(content, null, 2)}\n`;

test("the Orchestrator capability boundary rejects bypasses outside plugin adapters", () => {
  const base = {
    "apps/orchestrator/package.json": manifest({
      name: "@quatilo/orchestrator",
    }),
    "packages/acme/package.json": manifest({
      name: "acme",
      quatilo: { capability: "deploy" },
    }),
  };
  for (const [file, source] of [
    ["main.ts", 'import { spawn } from "node:child_process";'],
    ["main.ts", "Bun.spawn(['plugin']);"],
    ["main.ts", "Bun['spawn'](['plugin']);"],
    ["main.ts", "Bun.spawnSync(['plugin']);"],
    ["adapters/github-code-host.ts", 'import plugin from "acme";'],
    ["adapters/alert-message-digest.ts", 'import plugin from "acme/sub";'],
    ["app/run.ts", 'import x from "../adapters/capability-plugins.ts";'],
    ["app/run.ts", 'import x from "../adapters";'],
    ["domain/run.ts", 'import x from "../adapters/capability-plugins.ts";'],
  ]) {
    const violations = checkArchitecture({
      ...base,
      [`apps/orchestrator/src/${file}`]: source,
    });
    expect(
      violations.some(
        ({ rule }) => rule === "orchestrator-capability-boundary",
      ),
    ).toBe(true);
  }
  const allowed = checkArchitecture({
    ...base,
    "apps/orchestrator/src/adapters/capability-plugins.ts":
      "Bun.spawn(['plugin']);",
    "apps/orchestrator/src/main.ts": 'const text = "Bun.spawn"; // Bun.spawn\n',
  });
  expect(
    allowed.some(({ rule }) => rule === "orchestrator-capability-boundary"),
  ).toBe(false);
});

test("example plugin manifests enter the architecture tree", async () => {
  const tree = await readTree(root);
  expect(tree["examples/third-party-plugin/package.json"]).toBeDefined();
});

/** An app and a package that follow every rule, with one port. */
const valid: Tree = {
  "apps/studio/package.json": manifest({
    name: "@quatilo/studio",
    dependencies: {
      "@quatilo/contracts": "workspace:*",
      postgres: "3.4.0",
      zod: "4.0.0",
    },
  }),
  "apps/studio/src/domain/ticket.ts": [
    'import { z } from "zod";',
    'import { readEvent } from "@quatilo/contracts";',
    'import type { Effect } from "./effects/effect.ts";',
    "export const ticket = z.object({ id: z.string() });",
    "export type Ticket = { readonly id: string; readonly effects: Effect[] };",
    "export const read = readEvent;",
    "",
  ].join("\n"),
  "apps/studio/src/domain/effects/effect.ts":
    'export type Effect = { readonly kind: "notify" };\n',
  "apps/studio/src/ports.ts": [
    'import type { Ticket } from "./domain/ticket";',
    "export type Tickets = {",
    "  readonly load: (id: string) => Promise<Ticket | undefined>;",
    "};",
    "export interface SystemClock {",
    "  readonly now: () => string;",
    "}",
    "",
  ].join("\n"),
  "apps/studio/src/app/close-ticket.ts": [
    'import { ticket } from "../domain/ticket";',
    'import type { SystemClock, Tickets } from "../ports";',
    'import { helper } from "./helper";',
    "export const close = (tickets: Tickets, clock: SystemClock) => [ticket, helper, tickets, clock];",
    "",
  ].join("\n"),
  "apps/studio/src/app/helper.ts": "export const helper = 1;\n",
  "apps/studio/src/adapters/postgres-tickets.ts": [
    'import postgres from "postgres";',
    'import { readFileSync } from "node:fs";',
    'import type { Tickets } from "../ports";',
    'import { ticket } from "../domain/ticket";',
    'import { sql } from "./sql";',
    "export const postgresTickets = (): Tickets => ({ load: async () => undefined });",
    "export const unused = [postgres, readFileSync, ticket, sql];",
    "",
  ].join("\n"),
  "apps/studio/src/adapters/sql.ts": "export const sql = 1;\n",
  "apps/studio/src/adapters/system-clock.ts": [
    'import type { SystemClock } from "../ports";',
    "export const systemClock = (): SystemClock => ({ now: () => new Date().toISOString() });",
    "",
  ].join("\n"),
  "apps/studio/src/testing/tickets.fake.ts": [
    'import type { Tickets } from "../ports";',
    "export const fakeTickets = (): Tickets => ({ load: async () => undefined });",
    "",
  ].join("\n"),
  "apps/studio/src/testing/tickets.contract.ts": [
    'import { test } from "bun:test";',
    'import type { Tickets } from "../ports";',
    'import { ticket } from "../domain/ticket";',
    "export function ticketsContract(create: () => Tickets) { test(String(ticket), () => create()); }",
    "",
  ].join("\n"),
  "apps/studio/src/testing/system-clock.fake.ts": [
    'import type { SystemClock } from "../ports";',
    'export const fakeClock = (): SystemClock => ({ now: () => "2026-01-01T00:00:00Z" });',
    "",
  ].join("\n"),
  "apps/studio/src/testing/system-clock.contract.ts": [
    'import { test } from "bun:test";',
    'import type { SystemClock } from "../ports";',
    "export function systemClockContract(create: () => SystemClock) { test('now', () => create()); }",
    "",
  ].join("\n"),
  "apps/studio/src/main.ts": [
    'import { postgresTickets } from "./adapters/postgres-tickets";',
    'import { systemClock } from "./adapters/system-clock";',
    'import { close } from "./app/close-ticket";',
    "console.log(close(postgresTickets(), systemClock()));",
    "",
  ].join("\n"),
  "apps/studio/test/tickets.contract.test.ts": [
    'import { ticketsContract } from "../src/testing/tickets.contract";',
    'import { fakeTickets } from "../src/testing/tickets.fake";',
    "ticketsContract(fakeTickets);",
    "",
  ].join("\n"),
  "apps/studio/test/system-clock.contract.test.ts": [
    'import { systemClockContract } from "../src/testing/system-clock.contract.ts";',
    'import { fakeClock } from "../src/testing/system-clock.fake.ts";',
    "systemClockContract(fakeClock);",
    "",
  ].join("\n"),
  "apps/studio/test/close-ticket.test.ts": [
    'import { expect, test } from "bun:test";',
    'import { readFileSync } from "node:fs";',
    'import { close } from "../src/app/close-ticket";',
    'import { fakeTickets } from "../src/testing/tickets.fake";',
    'import { fakeClock } from "../src/testing/system-clock.fake";',
    'import type { Tickets } from "../src/ports";',
    'import { fixture } from "./fixtures/ticket";',
    "test('closes', () => expect(close(fakeTickets(), fakeClock())).toBeDefined());",
    "export const unused = [readFileSync, fixture] as Tickets[];",
    "",
  ].join("\n"),
  "apps/studio/test/fixtures/ticket.ts": "export const fixture = 1;\n",
  "apps/studio/test/integration/tickets.contract.test.ts": [
    'import postgres from "postgres";',
    'import { ticketsContract } from "../../src/testing/tickets.contract";',
    'import { postgresTickets } from "../../src/adapters/postgres-tickets";',
    "ticketsContract(postgresTickets);",
    "export const unused = postgres;",
    "",
  ].join("\n"),
  "apps/studio/test/integration/system-clock.contract.test.ts": [
    'import { systemClockContract } from "../../src/testing/system-clock.contract";',
    'import { systemClock } from "../../src/adapters/system-clock";',
    "systemClockContract(systemClock);",
    "",
  ].join("\n"),
  "apps/runner/package.json": manifest({ name: "@quatilo/runner" }),
  "apps/runner/src/main.ts": "export {};\n",
  "packages/contracts/package.json": manifest({
    name: "@quatilo/contracts",
    exports: {
      ".": "./src/index.ts",
      "./testing": "./src/testing/index.ts",
    },
    dependencies: { zod: "4.0.0" },
  }),
  "packages/contracts/src/index.ts": [
    'export { readEvent } from "./domain/read";',
    'export type { Store } from "./ports";',
    'export { store } from "./adapters/store";',
    'export * from "./app/use";',
    "",
  ].join("\n"),
  "packages/contracts/src/domain/read.ts":
    "export const readEvent = () => 1;\n",
  "packages/contracts/src/app/use.ts": "export const use = 1;\n",
  "packages/contracts/src/ports.ts":
    "export type Store = { readonly get: () => number };\n",
  "packages/contracts/src/adapters/store.ts": [
    'import type { Store } from "../ports";',
    "export const store = (): Store => ({ get: () => 1 });",
    "",
  ].join("\n"),
  "packages/contracts/src/testing/index.ts": [
    'export { fakeStore } from "./store.fake";',
    'export { storeContract } from "./store.contract";',
    "",
  ].join("\n"),
  "packages/contracts/src/testing/store.fake.ts": [
    'import type { Store } from "../ports";',
    "export const fakeStore = (): Store => ({ get: () => 1 });",
    "",
  ].join("\n"),
  "packages/contracts/src/testing/store.contract.ts": [
    'import { test } from "bun:test";',
    'import type { Store } from "../ports";',
    "export const storeContract = (create: () => Store) => test('get', () => create());",
    "",
  ].join("\n"),
  "packages/contracts/test/store.contract.test.ts": [
    'import { storeContract } from "../src/testing/store.contract";',
    'import { fakeStore } from "../src/testing/store.fake";',
    "storeContract(fakeStore);",
    "",
  ].join("\n"),
  "packages/contracts/test/integration/store.contract.test.ts": [
    'import { storeContract } from "../../src/testing/store.contract";',
    'import { store } from "../../src/adapters/store";',
    "storeContract(store);",
    "",
  ].join("\n"),
  "packages/contracts/test/domain/helpers.ts":
    'import { readFileSync } from "node:fs";\nexport const read = readFileSync;\n',
  "packages/contracts/test/integration/helpers/spawn.ts":
    'import { spawnSync } from "node:child_process";\nexport const run = spawnSync;\n',
  "packages/contracts/schemas/version.approved.v1.json": "{}\n",
};

function withFiles(changes: Record<string, string | null>): Tree {
  const kept = Object.entries(valid).filter(([path]) => !(path in changes));
  const added = Object.entries(changes).flatMap(([path, content]) =>
    content === null ? [] : [[path, content] as const],
  );
  return Object.fromEntries([...kept, ...added]);
}

function append(path: string, line: string): Record<string, string> {
  return { [path]: `${line}\n${valid[path] ?? ""}` };
}

const studio = "apps/studio";
const domainFile = `${studio}/src/domain/ticket.ts`;
const appFile = `${studio}/src/app/close-ticket.ts`;
const adapterFile = `${studio}/src/adapters/postgres-tickets.ts`;
const fakeFile = `${studio}/src/testing/tickets.fake.ts`;
const fastTest = `${studio}/test/close-ticket.test.ts`;

/** Each case plants one violation in the valid tree; the rule must report it. */
const planted: { rule: RuleId; name: string; tree: Tree }[] = [
  {
    rule: "fact-log-tables",
    name: "a workspace directly querying fact-log storage",
    tree: withFiles({
      [adapterFile]: "export const query = `select * from quatilo.facts`;\n",
    }),
  },
  {
    rule: "orchestrator-capability-boundary",
    name: "a direct plugin process outside its adapter",
    tree: withFiles({
      "apps/orchestrator/package.json": manifest({
        name: "@quatilo/orchestrator",
      }),
      "apps/orchestrator/src/main.ts": "Bun.spawn(['plugin']);",
    }),
  },
  {
    rule: "folder-responsibility",
    name: "a helper folder outside the layers",
    tree: withFiles({ [`${studio}/src/util/strings.ts`]: "export {};\n" }),
  },
  {
    rule: "folder-responsibility",
    name: "an app with src/index.ts",
    tree: withFiles({ [`${studio}/src/index.ts`]: "export {};\n" }),
  },
  {
    rule: "folder-responsibility",
    name: "a package scripts folder",
    tree: withFiles({ "packages/contracts/scripts/export.ts": "export {};\n" }),
  },
  {
    rule: "folder-responsibility",
    name: "code in a data folder",
    tree: withFiles({ "packages/contracts/schemas/render.js": "export {};\n" }),
  },
  {
    rule: "domain-imports",
    name: "the domain importing the application",
    tree: withFiles(
      append(domainFile, 'import { close } from "../app/close-ticket";'),
    ),
  },
  {
    rule: "domain-imports",
    name: "the domain importing a type from the ports",
    tree: withFiles(
      append(domainFile, 'import type { Tickets } from "../ports";'),
    ),
  },
  {
    rule: "domain-imports",
    name: "the domain importing node:fs",
    tree: withFiles(
      append(domainFile, 'import { readFileSync } from "node:fs";'),
    ),
  },
  {
    rule: "domain-imports",
    name: "the domain importing a package's fakes",
    tree: withFiles(
      append(domainFile, 'import { fake } from "@quatilo/contracts/testing";'),
    ),
  },
  {
    rule: "ports-imports",
    name: "ports.ts importing an adapter type",
    tree: withFiles(
      append(
        `${studio}/src/ports.ts`,
        'import type { X } from "./adapters/sql";',
      ),
    ),
  },
  {
    rule: "app-imports",
    name: "the application importing an adapter",
    tree: withFiles(append(appFile, 'import { sql } from "../adapters/sql";')),
  },
  {
    rule: "app-imports",
    name: "the application importing postgres",
    tree: withFiles(append(appFile, 'import postgres from "postgres";')),
  },
  {
    rule: "adapters-imports",
    name: "an adapter importing a use case",
    tree: withFiles(
      append(adapterFile, 'import { close } from "../app/close-ticket";'),
    ),
  },
  {
    rule: "adapters-imports",
    name: "an adapter importing a fake",
    tree: withFiles(
      append(
        adapterFile,
        'import { fakeTickets } from "../testing/tickets.fake";',
      ),
    ),
  },
  {
    rule: "testing-imports",
    name: "a fake importing an adapter",
    tree: withFiles(append(fakeFile, 'import { sql } from "../adapters/sql";')),
  },
  {
    rule: "testing-imports",
    name: "a fake importing node:fs",
    tree: withFiles(
      append(fakeFile, 'import { readFileSync } from "node:fs";'),
    ),
  },
  {
    rule: "main-imports",
    name: "main.ts importing a fake",
    tree: withFiles(
      append(
        `${studio}/src/main.ts`,
        'import { fakeTickets } from "./testing/tickets.fake";',
      ),
    ),
  },
  {
    rule: "index-imports",
    name: "a package index re-exporting its fakes",
    tree: withFiles(
      append(
        "packages/contracts/src/index.ts",
        'export * from "./testing/index";',
      ),
    ),
  },
  {
    rule: "src-imports-outside-src",
    name: "the domain importing a test fixture",
    tree: withFiles(
      append(
        domainFile,
        'import { fixture } from "../../test/fixtures/ticket";',
      ),
    ),
  },
  {
    rule: "src-imports-outside-src",
    name: "main.ts importing the package manifest",
    tree: withFiles(
      append(
        `${studio}/src/main.ts`,
        'import manifest from "../package.json";',
      ),
    ),
  },
  {
    rule: "fast-test-imports",
    name: "a fast test importing an adapter",
    tree: withFiles(
      append(fastTest, 'import { sql } from "../src/adapters/sql";'),
    ),
  },
  {
    rule: "fast-test-imports",
    name: "a fast test importing main.ts",
    tree: withFiles(append(fastTest, 'import "../src/main";')),
  },
  {
    rule: "fast-test-imports",
    name: "a fast test importing postgres",
    tree: withFiles(append(fastTest, 'import postgres from "postgres";')),
  },
  {
    rule: "fast-test-imports",
    name: "a fast test helper spawning a process",
    tree: withFiles(
      append(
        `${studio}/test/fixtures/ticket.ts`,
        'import { spawn } from "node:child_process";',
      ),
    ),
  },
  {
    rule: "workspace-relative-import",
    name: "an app importing a package by relative path",
    tree: withFiles(
      append(
        appFile,
        'import { readEvent } from "../../../../packages/contracts/src/index";',
      ),
    ),
  },
  {
    rule: "workspace-relative-import",
    name: "a test importing another workspace by relative path",
    tree: withFiles(append(fastTest, 'import "../../runner/src/main";')),
  },
  {
    rule: "no-app-import",
    name: "a package importing an app",
    tree: withFiles(
      append(
        "packages/contracts/src/adapters/store.ts",
        'import "@quatilo/studio";',
      ),
    ),
  },
  {
    rule: "no-app-import",
    name: "a page in TSX importing another app",
    tree: withFiles({
      [`${studio}/src/adapters/page/App.tsx`]:
        'import "@quatilo/runner";\nexport const App = () => <div className="x" data-theme="light" />;',
    }),
  },
  {
    rule: "declared-dependency",
    name: "an undeclared library",
    tree: withFiles(append(adapterFile, 'import { Pool } from "pg";')),
  },
  {
    rule: "declared-dependency",
    name: "a builtin without the node: prefix",
    tree: withFiles(append(adapterFile, 'import { readFileSync } from "fs";')),
  },
  {
    rule: "package-exports",
    name: "a package exporting main.ts",
    tree: withFiles({
      "packages/contracts/package.json": manifest({
        name: "@quatilo/contracts",
        exports: { ".": "./src/main.ts" },
        dependencies: { zod: "4.0.0" },
      }),
    }),
  },
  {
    rule: "package-exports",
    name: "a package without exports",
    tree: withFiles({
      "packages/contracts/package.json": manifest({
        name: "@quatilo/contracts",
        dependencies: { zod: "4.0.0" },
      }),
    }),
  },
  {
    rule: "package-exports",
    name: "an app with exports",
    tree: withFiles({
      "apps/runner/package.json": manifest({
        name: "@quatilo/runner",
        exports: { ".": "./src/main.ts" },
      }),
    }),
  },
  {
    rule: "package-exports",
    name: "a ./testing export without src/testing/index.ts",
    tree: withFiles({ "packages/contracts/src/testing/index.ts": null }),
  },
  {
    rule: "ports-types-only",
    name: "a value in ports.ts",
    tree: withFiles(
      append(`${studio}/src/ports.ts`, "export const timeout = 5;"),
    ),
  },
  {
    rule: "ports-types-only",
    name: "a value import in ports.ts",
    tree: withFiles({
      [`${studio}/src/ports.ts`]: (
        valid[`${studio}/src/ports.ts`] ?? ""
      ).replace("import type { Ticket }", "import { Ticket }"),
    }),
  },
  {
    rule: "port-files",
    name: "a port without its fake",
    tree: withFiles({ [fakeFile]: null }),
  },
  {
    rule: "port-files",
    name: "a port without its integration contract test",
    tree: withFiles({
      [`${studio}/test/integration/system-clock.contract.test.ts`]: null,
    }),
  },
  {
    rule: "port-files",
    name: "a new port without any of its files",
    tree: withFiles(
      append(
        `${studio}/src/ports.ts`,
        "export type Mailer = { send: () => void };",
      ),
    ),
  },
  {
    rule: "port-tests",
    name: "a fast contract test that runs the suite on the adapter",
    tree: withFiles({
      [`${studio}/test/tickets.contract.test.ts`]: [
        'import { ticketsContract } from "../src/testing/tickets.contract";',
        "ticketsContract(() => ({ load: async () => undefined }));",
        "",
      ].join("\n"),
    }),
  },
  {
    rule: "port-tests",
    name: "an integration contract test without an adapter",
    tree: withFiles({
      [`${studio}/test/integration/tickets.contract.test.ts`]: [
        'import { ticketsContract } from "../../src/testing/tickets.contract";',
        'import { fakeTickets } from "../../src/testing/tickets.fake";',
        "ticketsContract(fakeTickets);",
        "",
      ].join("\n"),
    }),
  },
];

describe("the valid tree", () => {
  test("passes every rule", () => {
    expect(checkArchitecture(valid)).toEqual([]);
  });
});

describe("the repository", () => {
  test("passes every rule", async () => {
    expect(checkArchitecture(await readTree(root))).toEqual([]);
  });
});

describe("planted violations", () => {
  for (const { rule, name, tree } of planted)
    test(`${rule}: ${name}`, () => {
      const found = checkArchitecture(tree);
      expect(
        found.map((violation) => violation.rule),
        JSON.stringify(found),
      ).toContain(rule);
    });

  test("every rule has at least one planted violation", () => {
    const covered = new Set(planted.map(({ rule }) => rule));
    expect(
      Object.keys(rules).filter((rule) => !covered.has(rule as RuleId)),
    ).toEqual([]);
  });

  test("integration tests may use repository tooling in scripts/, nothing else may", () => {
    const tooling =
      'import { recreate } from "../../../../../scripts/db-recreate.ts";';
    expect(
      checkArchitecture(
        withFiles(
          append(
            "packages/contracts/test/integration/helpers/spawn.ts",
            tooling,
          ),
        ),
      ),
    ).toEqual([]);
    expect(
      checkArchitecture(
        withFiles(
          append(fastTest, tooling.replace("../../../../../", "../../../")),
        ),
      ).map((violation) => violation.rule),
    ).toContain("workspace-relative-import");
  });

  test("a violation names the file, the rule and a fix", () => {
    const tree = withFiles(
      append(domainFile, 'import { readFileSync } from "node:fs";'),
    );
    expect(checkArchitecture(tree)).toEqual([
      {
        file: domainFile,
        rule: "domain-imports",
        message: expect.stringContaining(
          "pure allowlist: zod, @quatilo/contracts",
        ),
      },
    ]);
  });
});

describe("helpers", () => {
  test("imports include type-only imports, re-exports and dynamic imports", () => {
    const imports = importsOf(
      [
        'import type { A } from "./a";',
        'import { type B } from "./b";',
        'import {\n  C,\n} from "./c";',
        'export * from "./d";',
        'export type { E } from "./e";',
        'import "./f";',
        'const g = await import("./g");',
        "const text = \"not an import from './h'\";",
        "",
      ].join("\n"),
    );
    expect(imports.map(({ specifier }) => specifier).toSorted()).toEqual([
      "./a",
      "./b",
      "./c",
      "./d",
      "./e",
      "./f",
      "./g",
    ]);
    expect(
      imports
        .filter(({ typeOnly }) => typeOnly)
        .map(({ specifier }) => specifier)
        .toSorted(),
    ).toEqual(["./a", "./b", "./e"]);
  });

  test("port names become kebab-case file names", () => {
    expect(
      ["SchemaFiles", "HTTPClient", "Clock", "FactStore2"].map(kebab),
    ).toEqual(["schema-files", "http-client", "clock", "fact-store2"]);
  });

  test("every exported type of ports.ts is a port", () => {
    expect(
      portsOf(
        "type Local = 1;\nexport type A = {};\nexport interface B {}\nexport const c = 1;\n",
      ),
    ).toEqual(["A", "B"]);
  });
});

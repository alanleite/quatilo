// Plants code in a temporary copy of the repository's Biome configuration and
// lints it with the repository's Biome: every syntax rule of
// docs/architecture/code.md must fail on its planted violation and pass on the
// same code outside its scope and on valid code. One Biome run checks every
// case. (`biome lint --stdin-file-path` prints no diagnostics in Biome 2.6,
// so the cases are real files under the copied configuration.)
import { afterAll, describe, expect, test } from "bun:test";
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const root = join(import.meta.dir, "..");
const biome = Bun.resolveSync("@biomejs/biome/bin/biome", root);
const config = JSON.parse(readFileSync(join(root, "biome.json"), "utf8")) as {
  overrides: {
    linter?: {
      rules?: {
        style?: {
          noRestrictedGlobals?: {
            options: { deniedGlobals: Record<string, string> };
          };
        };
      };
    };
  }[];
};
const deniedGlobals = Object.keys(
  config.overrides.find(
    (override) => override.linter?.rules?.style?.noRestrictedGlobals,
  )?.linter?.rules?.style?.noRestrictedGlobals?.options.deniedGlobals ?? {},
);
const pluginRules = readdirSync(join(root, "scripts/code-rules"))
  .filter((name) => name.endsWith(".grit"))
  .flatMap((name) => [
    ...readFileSync(join(root, "scripts/code-rules", name), "utf8").matchAll(
      /message="([a-z-]+):/g,
    ),
  ])
  .map((match) => match[1] ?? "");

/** A rule is a plugin id (`no-class`) or a Biome rule with the text its message names. */
type Expected = { plugin: string } | { biome: string; names: string };

interface Case {
  name: string;
  path: string;
  code: string;
  /** Absent: the file must have no diagnostic. */
  fails?: Expected;
}

const domain = "apps/studio/src/domain";
const app = "packages/contracts/src/app";
const adapters = "apps/studio/src/adapters";

function failing(
  plugin: string,
  path: string,
  code: string,
  name = plugin,
): Case {
  return { name: `${name} fails in ${path}`, path, code, fails: { plugin } };
}

function passing(name: string, path: string, code: string): Case {
  return { name: `${name} passes in ${path}`, path, code };
}

const classes: Case[] = [
  failing("no-class", "scripts/tool.ts", "export class Tool {}\n"),
  failing(
    "no-class",
    `${domain}/expression.ts`,
    "export const Tool = class {};\n",
    "class expression",
  ),
  failing(
    "no-class",
    ".opencode/pstack/default.ts",
    "export default class {}\n",
    "default class",
  ),
  failing(
    "no-class",
    "apps/runner/test/error.test.ts",
    "export class Refused extends Error {}\n",
    "error subclass",
  ),
  failing(
    "no-this",
    "scripts/this.ts",
    "export function name(this: { n: string }) {\n  return this.n;\n}\n",
  ),
  failing(
    "no-instanceof",
    "packages/contracts/src/index-like.ts",
    "export const isError = (value: unknown) => value instanceof Error;\n",
  ),
  failing(
    "no-decorator",
    "scripts/decorated.ts",
    "declare function sealed(target: unknown): void;\n@sealed\nexport class Box {}\n",
  ),
  passing(
    "a function returning a record of functions",
    "scripts/port.ts",
    "export function counter(start: number) {\n  return { next: () => start + 1 };\n}\nexport const isError = (value: unknown) => Error.isError(value);\n",
  ),
];

const purityCode: Record<string, string> = {
  "pure-clock": "export const now = () => Date.now();\n",
  "pure-random": "export const roll = () => Math.random();\n",
  "pure-import-meta": "export const here = import.meta.dir;\n",
  "pure-dynamic-import": 'export const load = () => import("zod");\n',
};

const purity: Case[] = [
  ...Object.entries(purityCode).flatMap(([rule, code]) => [
    failing(rule, `${domain}/${rule}.ts`, code),
    failing(rule, `${app}/${rule}.ts`, code),
    passing(rule, `${adapters}/${rule}.ts`, code),
    passing(rule, `apps/studio/test/${rule}.test.ts`, code),
    passing(rule, `scripts/domain/${rule}.ts`, code),
  ]),
  failing(
    "pure-clock",
    `${domain}/new-date.ts`,
    "export const now = () => new Date();\n",
    "new Date()",
  ),
  failing(
    "pure-clock",
    `${domain}/new-date-bare.ts`,
    "export const now = () => new Date;\n",
    "new Date",
  ),
  passing(
    "time as data",
    `${domain}/time.ts`,
    "export const parse = (time: string) => new Date(time).getTime() + Date.parse(time);\n",
  ),
  ...deniedGlobals.flatMap((global) => {
    const code = `export const use = () => ${global};\n`;
    const fails = { biome: "lint/style/noRestrictedGlobals", names: global };
    return [
      {
        name: `global ${global} fails in the domain`,
        path: `${domain}/global-${global}.ts`,
        code,
        fails,
      },
      {
        name: `global ${global} fails in the app layer`,
        path: `${app}/global-${global}.ts`,
        code,
        fails,
      },
      passing(`global ${global}`, `${adapters}/global-${global}.ts`, code),
    ];
  }),
  passing(
    "a local named like a global",
    `${domain}/shadow.ts`,
    "export const use = (console: string, process: number) => console + String(process);\n",
  ),
];

const mutations: Record<string, string[]> = {
  "immutable-property": [
    "export const f = (o: { a: number }) => {\n  o.a = 1;\n};\n",
    'export const f = (o: Record<string, number>) => {\n  o["a"] = 1;\n};\n',
    "export const f = (o: { a: number }) => {\n  o.a += 1;\n};\n",
    "export const f = (o: { a: number }) => {\n  o.a++;\n};\n",
    "export const f = (o: { a: number }) => {\n  [o.a] = [1];\n};\n",
  ],
  "immutable-delete": [
    "export const f = (o: { a?: number }) => {\n  delete o.a;\n};\n",
  ],
  "immutable-method": [
    "push",
    "pop",
    "shift",
    "unshift",
    "splice",
    "sort",
    "reverse",
    "fill",
    "copyWithin",
    "set",
    "add",
    "delete",
    "clear",
  ]
    .map(
      (method) =>
        `export const f = (o: Record<string, (...args: number[]) => unknown>) => o.${method}(1, 2);\n`,
    )
    .concat([
      'export const f = (o: number[]) => o["sort"]();\n',
      "export const f = (o?: number[]) => o?.sort();\n",
    ]),
  "immutable-object": [
    "Object.assign",
    "Object.defineProperty",
    "Object.defineProperties",
    "Object.setPrototypeOf",
    "Reflect.set",
    "Reflect.deleteProperty",
    "Reflect.defineProperty",
  ].map((call) => `export const f = (o: object) => ${call}(o, "a", {});\n`),
};

const immutability: Case[] = [
  ...Object.entries(mutations).flatMap(([rule, codes]) =>
    codes.flatMap((code, index) => [
      failing(rule, `${domain}/${rule}-${index}.ts`, code),
      failing(
        rule,
        `packages/contracts/src/domain/sub/${rule}-${index}.ts`,
        code,
      ),
      passing(rule, `${app}/${rule}-${index}.ts`, code),
      passing(rule, `packages/contracts/test/domain/${rule}-${index}.ts`, code),
    ]),
  ),
  {
    name: "a reassigned parameter fails in the domain",
    path: `${domain}/parameter.ts`,
    code: "export const f = (n: number) => {\n  n = 2;\n  return n;\n};\n",
    fails: { biome: "lint/style/noParameterAssign", names: "parameter" },
  },
  passing(
    "a reassigned parameter",
    `${app}/parameter.ts`,
    "export const f = (n: number) => {\n  n = 2;\n  return n;\n};\n",
  ),
  passing(
    "new values instead of mutation",
    `${domain}/new-values.ts`,
    [
      "export function f(o: { a: number }, list: readonly number[]) {",
      "  let total = 0;",
      "  for (let i = 0; i < list.length; i++) total += list[i] ?? 0;",
      "  const { a: _, ...rest } = o;",
      "  return {",
      "    ...rest,",
      "    total,",
      "    sorted: list.toSorted(),",
      "    reversed: list.toReversed(),",
      "    map: new Map(list.map((n) => [n, n])),",
      "    fields: Object.fromEntries([['a', 1]]),",
      "  };",
      "}",
      "",
    ].join("\n"),
  ),
];

const cases = [...classes, ...purity, ...immutability];

interface Diagnostic {
  category: string;
  message: string;
  location: { path: string };
}

const workdir = mkdtempSync(join(tmpdir(), "quatilo-code-rules-"));
afterAll(() => rmSync(workdir, { recursive: true, force: true }));

function lintCases(): Map<string, Diagnostic[]> {
  cpSync(join(root, "biome.json"), join(workdir, "biome.json"));
  cpSync(
    join(root, "scripts/code-rules"),
    join(workdir, "scripts/code-rules"),
    {
      recursive: true,
      filter: (source) => !source.endsWith(".ts"),
    },
  );
  for (const { path, code } of cases) {
    mkdirSync(dirname(join(workdir, path)), { recursive: true });
    writeFileSync(join(workdir, path), code);
  }
  const result = Bun.spawnSync(
    [
      process.execPath,
      biome,
      "lint",
      "--reporter=json",
      "--max-diagnostics=none",
      ...cases.map(({ path }) => path),
    ],
    { cwd: workdir, stdout: "pipe", stderr: "pipe" },
  );
  const report = JSON.parse(result.stdout.toString()) as {
    diagnostics: Diagnostic[];
  };
  return Map.groupBy(report.diagnostics, (entry) => entry.location.path);
}

const diagnostics = lintCases();

function matches(diagnostic: Diagnostic, expected: Expected): boolean {
  return "plugin" in expected
    ? diagnostic.category === "plugin" &&
        diagnostic.message.startsWith(`${expected.plugin}: `)
    : diagnostic.category === expected.biome &&
        diagnostic.message.includes(expected.names);
}

/** Diagnostics of the code rules, not of Biome's other recommended rules. */
function isCodeRule(diagnostic: Diagnostic): boolean {
  return [
    "plugin",
    "lint/style/noRestrictedGlobals",
    "lint/style/noParameterAssign",
  ].includes(diagnostic.category);
}

describe("code rules", () => {
  test("the copied configuration loads every plugin", () => {
    const pluginErrors = [...diagnostics.values()]
      .flat()
      .filter(
        (entry) =>
          entry.message.includes("plugin") && entry.category !== "plugin",
      );
    expect(pluginErrors).toEqual([]);
  });

  for (const { name, path, fails } of cases)
    test(name, () => {
      const found = diagnostics.get(path) ?? [];
      if (fails === undefined)
        expect(found.filter(isCodeRule).map((entry) => entry.message)).toEqual(
          [],
        );
      else
        expect(
          found.some((entry) => matches(entry, fails)),
          `${path}: ${JSON.stringify(found.map((entry) => entry.message))}`,
        ).toBe(true);
    });

  test("every plugin rule has a planted violation and a passing case", () => {
    const planted = cases.flatMap(({ fails }) =>
      fails && "plugin" in fails ? [fails.plugin] : [],
    );
    expect(pluginRules.length).toBeGreaterThan(0);
    for (const rule of pluginRules) expect(planted).toContain(rule);
  });

  test("every denied global has a planted violation", () => {
    expect(deniedGlobals.length).toBeGreaterThan(0);
    for (const global of deniedGlobals)
      expect(
        cases.some(
          ({ fails }) => fails && "names" in fails && fails.names === global,
        ),
      ).toBe(true);
  });
});

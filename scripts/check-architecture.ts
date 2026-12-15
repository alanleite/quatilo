/**
 * Checks the structure rules of docs/architecture/code.md over every workspace
 * in apps/* and packages/*: where code lives, which layer imports which, how
 * workspaces depend on each other, what a package exports, that ports.ts holds
 * only types, and that each port has its fake, contract suite and tests.
 * Syntax rules (no classes, pure domain and app, immutable domain) are Biome
 * plugins in scripts/code-rules/.
 *
 *   bun scripts/check-architecture.ts
 *
 * Prints one `file: rule id: message` line per violation and exits 1 when
 * there is any. `checkArchitecture` is pure: it reads an in-memory tree.
 */
import { posix } from "node:path";

/** Repository-relative path (with `/`) to file content. */
export type Tree = Readonly<Record<string, string>>;

export interface Violation {
  file: string;
  rule: RuleId;
  message: string;
}

export const rules = {
  "folder-responsibility":
    "Code sits in src/domain, src/app, src/adapters, src/testing, src/ports.ts, src/main.ts, src/index.ts (packages only) or test/",
  "domain-imports": "src/domain imports only src/domain and the pure allowlist",
  "ports-imports":
    "src/ports.ts imports only src/domain and the pure allowlist",
  "app-imports":
    "src/app imports only src/domain, src/app, src/ports.ts and the pure allowlist",
  "adapters-imports":
    "src/adapters never imports src/app, src/testing, src/main.ts or src/index.ts",
  "testing-imports":
    "src/testing imports only src/testing, src/ports.ts, src/domain, the pure allowlist and bun:test",
  "main-imports": "src/main.ts never imports src/testing",
  "index-imports": "src/index.ts never imports src/testing or src/main.ts",
  "src-imports-outside-src":
    "Nothing in src/ imports test/ or a file outside src/ by relative path",
  "fast-test-imports":
    "Fast tests never import src/adapters, src/main.ts or infrastructure modules",
  "workspace-relative-import":
    "Workspaces import each other only by package name, never by a relative path; only test/integration may reach scripts/",
  "no-app-import": "Nothing imports an app",
  "declared-dependency":
    "Every bare import is declared in the importer's package.json",
  "package-exports":
    'A package exports "." as ./src/index.ts and optionally "./testing" as ./src/testing/index.ts; an app exports nothing',
  "ports-types-only": "src/ports.ts holds only types",
  "port-files":
    "Each port in src/ports.ts has a fake, a contract suite, a fast contract test and an integration contract test",
  "port-tests":
    "The fast contract test runs the suite against the fake; the integration contract test runs it against an adapter",
  "fact-log-tables":
    "Only the fact-log package accesses its tables, except the development dashboard",
  "orchestrator-capability-boundary":
    "The Orchestrator reaches capability plugins only through their adapters and ports",
} as const;

export type RuleId = keyof typeof rules;

/** Bare imports allowed in domain, app, ports.ts and testing. */
const pureAllowlist = ["zod", "@quatilo/contracts"];
/** Modules a fast test never imports: they reach real infrastructure. */
const infrastructureModules = [
  "postgres",
  "node:child_process",
  "child_process",
  "node:net",
  "net",
  "node:http",
  "http",
  "node:https",
  "https",
  "bun:sqlite",
];
const codeFile = /\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/;
const layers = ["domain", "app", "adapters", "testing"] as const;

type Region =
  | (typeof layers)[number]
  | "ports"
  | "main"
  | "index"
  | "src-other"
  | "test"
  | "integration"
  | "workspace-other";

interface Workspace {
  dir: string;
  kind: "app" | "package";
  manifest: Manifest;
}

interface Manifest {
  name?: string;
  exports?: unknown;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
}

interface Import {
  specifier: string;
  typeOnly: boolean;
}

const transpiler = new Bun.Transpiler({ loader: "ts" });
const tsxTranspiler = new Bun.Transpiler({ loader: "tsx" });

function usesBunSpawn(source: string): boolean {
  const tokens =
    /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`|\bBun\s*(?:\.\s*spawn(?:Sync)?\b|\[\s*["']spawn(?:Sync)?["']\s*\])/g;
  return [...source.matchAll(tokens)].some(([token]) =>
    token.startsWith("Bun"),
  );
}

/**
 * Static and dynamic imports, including `import type` and re-exports. Bun's
 * scanner drops type-only imports, so they are added from the import and
 * export statements that name a module.
 */
export function importsOf(source: string, tsx = false): Import[] {
  const runtime = (tsx ? tsxTranspiler : transpiler)
    .scanImports(source)
    .map((entry) => entry.path);
  const statements = [
    ...source.matchAll(
      /^\s*(?:import|export)\b[^;'"`]*?\bfrom\s*["']([^"']+)["']/gm,
    ),
    ...source.matchAll(/^\s*import\s*["']([^"']+)["']/gm),
    ...source.matchAll(/\bimport\(\s*["']([^"']+)["']\s*\)/g),
  ].map((match) => match[1] ?? "");
  const typeOnly = statements.filter(
    (specifier) => specifier !== "" && !runtime.includes(specifier),
  );
  return [
    ...[...new Set(runtime)].map((specifier) => ({
      specifier,
      typeOnly: false,
    })),
    ...[...new Set(typeOnly)].map((specifier) => ({
      specifier,
      typeOnly: true,
    })),
  ];
}

/** `SchemaFiles` -> `schema-files`, `HTTPClient` -> `http-client`. */
export function kebab(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, "$1-$2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1-$2")
    .toLowerCase();
}

/** The types src/ports.ts exports; each one is a port. */
export function portsOf(source: string): string[] {
  return [
    ...source.matchAll(
      /^\s*export\s+(?:declare\s+)?(?:type|interface)\s+(\w+)/gm,
    ),
  ].map((match) => match[1] ?? "");
}

function stripExtension(name: string): string {
  return name.replace(/\.(?:ts|tsx|mts|cts|js|jsx|mjs|cjs)$/, "");
}

/** Where a workspace file sits in the layout. */
function regionOf(workspace: string, file: string): Region {
  const parts = file.slice(workspace.length + 1).split("/");
  if (parts[0] === "test")
    return parts.slice(1, -1).includes("integration") ? "integration" : "test";
  if (parts[0] !== "src" || parts.length < 2) return "workspace-other";
  if (parts.length > 2)
    return layers.find((layer) => layer === parts[1]) ?? "src-other";
  const base = stripExtension(parts[1] ?? "");
  return base === "ports" || base === "main" || base === "index"
    ? base
    : "src-other";
}

/** The region an import resolves to; `../domain` names the folder itself. */
function targetRegion(workspace: string, target: string): Region {
  const parts = target.slice(workspace.length + 1).split("/");
  const layer = layers.find((name) => name === stripExtension(parts[1] ?? ""));
  if (parts[0] === "src" && parts.length === 2 && layer) return layer;
  return regionOf(workspace, target);
}

function packageName(specifier: string): string {
  const parts = specifier.split("/");
  return specifier.startsWith("@")
    ? parts.slice(0, 2).join("/")
    : (parts[0] ?? specifier);
}

function isBuiltin(specifier: string): boolean {
  return (
    specifier === "bun" ||
    specifier.startsWith("bun:") ||
    specifier.startsWith("node:")
  );
}

/** The pure allowlist and its subpaths, except a package's `/testing` fakes. */
function isPure(specifier: string): boolean {
  return (
    !specifier.endsWith("/testing") &&
    pureAllowlist.some(
      (entry) => specifier === entry || specifier.startsWith(`${entry}/`),
    )
  );
}

function parseManifest(content: string | undefined): Manifest | undefined {
  if (content === undefined) return undefined;
  try {
    return JSON.parse(content) as Manifest;
  } catch {
    return undefined;
  }
}

function workspacesOf(tree: Tree): Workspace[] {
  return Object.keys(tree)
    .filter((file) => /^(?:apps|packages)\/[^/]+\/package\.json$/.test(file))
    .toSorted()
    .flatMap((file) => {
      const manifest = parseManifest(tree[file]);
      const dir = posix.dirname(file);
      return manifest
        ? [
            {
              dir,
              kind: dir.startsWith("apps/")
                ? ("app" as const)
                : ("package" as const),
              manifest,
            },
          ]
        : [];
    });
}

const allowedRelative: Partial<Record<Region, readonly Region[]>> = {
  domain: ["domain"],
  ports: ["domain"],
  app: ["domain", "app", "ports"],
  adapters: ["adapters", "ports", "domain"],
  testing: ["testing", "ports", "domain"],
  main: ["domain", "app", "adapters", "ports", "main", "index", "src-other"],
  index: ["domain", "app", "ports", "adapters"],
};

const layerRule: Partial<Record<Region, RuleId>> = {
  domain: "domain-imports",
  ports: "ports-imports",
  app: "app-imports",
  adapters: "adapters-imports",
  testing: "testing-imports",
  main: "main-imports",
  index: "index-imports",
};

const regionLabel: Record<Region, string> = {
  domain: "src/domain",
  app: "src/app",
  adapters: "src/adapters",
  testing: "src/testing",
  ports: "src/ports.ts",
  main: "src/main.ts",
  index: "src/index.ts",
  "src-other": "a file outside the layout",
  test: "test/",
  integration: "test/integration/",
  "workspace-other": "a file outside src/",
};

function bareAllowed(region: Region, specifier: string): boolean {
  if (region === "domain" || region === "app" || region === "ports")
    return isPure(specifier);
  if (region === "testing")
    return (
      isPure(specifier) ||
      specifier === "bun:test" ||
      /^@quatilo\/[^/]+\/testing$/.test(specifier)
    );
  return true;
}

function folderViolations(workspace: Workspace, file: string): Violation[] {
  const region = regionOf(workspace.dir, file);
  const isTs = file.endsWith(".ts");
  const fine =
    (layers as readonly string[]).includes(region) ||
    region === "test" ||
    region === "integration" ||
    (region === "ports" && isTs) ||
    (region === "main" && isTs) ||
    (region === "index" && isTs && workspace.kind === "package");
  if (fine) return [];
  const hint =
    region === "index"
      ? "an app has no src/index.ts; its entry is src/main.ts"
      : "move it to src/domain, src/app, src/adapters, src/testing or test/, or into src/ports.ts, src/main.ts or src/index.ts";
  return [
    {
      file,
      rule: "folder-responsibility",
      message: `code outside the workspace layout: ${hint}`,
    },
  ];
}

function importViolations(
  workspace: Workspace,
  appNames: ReadonlySet<string>,
  file: string,
  source: string,
): Violation[] {
  const region = regionOf(workspace.dir, file);
  const declared = new Set(
    [
      workspace.manifest.dependencies,
      workspace.manifest.devDependencies,
      workspace.manifest.peerDependencies,
      workspace.manifest.optionalDependencies,
    ].flatMap((section) => Object.keys(section ?? {})),
  );
  const inSrc = (layers as readonly string[])
    .concat(["ports", "main", "index", "src-other"])
    .includes(region);
  return importsOf(source, file.endsWith(".tsx")).flatMap(
    ({ specifier, typeOnly }): Violation[] => {
      const kind = typeOnly ? "type import" : "import";
      if (specifier.startsWith(".")) {
        const target = posix.normalize(
          posix.join(posix.dirname(file), specifier),
        );
        // Integration tests may use the repository's tooling, such as the
        // database setup of scripts/db-prepare.ts; nothing else leaves the workspace.
        if (region === "integration" && target.startsWith("scripts/"))
          return [];
        if (!target.startsWith(`${workspace.dir}/`))
          return [
            {
              file,
              rule: "workspace-relative-import",
              message: `${kind} "${specifier}" leaves ${workspace.dir}; import another workspace by its package name`,
            },
          ];
        const to = targetRegion(workspace.dir, target);
        if (
          inSrc &&
          (to === "test" || to === "integration" || to === "workspace-other")
        )
          return [
            {
              file,
              rule: "src-imports-outside-src",
              message: `${kind} "${specifier}" reaches ${regionLabel[to]} from src/; src/ never depends on tests or files outside src/`,
            },
          ];
        if (region === "test" && (to === "adapters" || to === "main"))
          return [
            {
              file,
              rule: "fast-test-imports",
              message: `${kind} "${specifier}" reaches ${regionLabel[to]}; fast tests use the fakes in src/testing, and adapter tests go in test/integration/`,
            },
          ];
        const allowed = allowedRelative[region];
        const rule = layerRule[region];
        if (allowed && rule && !allowed.includes(to))
          return [
            {
              file,
              rule,
              message: `${kind} "${specifier}" reaches ${regionLabel[to]}; ${regionLabel[region]} may import only ${allowed.map((entry) => regionLabel[entry]).join(", ")}`,
            },
          ];
        return [];
      }
      const name = packageName(specifier);
      const found: Violation[] = [];
      if (appNames.has(name))
        found.push({
          file,
          rule: "no-app-import",
          message: `${kind} "${specifier}" is an app; apps talk only through events in PostgreSQL`,
        });
      if (
        !isBuiltin(specifier) &&
        !declared.has(name) &&
        name !== workspace.manifest.name
      )
        found.push({
          file,
          rule: "declared-dependency",
          message: `${kind} "${specifier}" is not declared in ${workspace.dir}/package.json; add "${name}" to its dependencies (builtins need the node: prefix)`,
        });
      if (region === "test" && infrastructureModules.includes(specifier))
        found.push({
          file,
          rule: "fast-test-imports",
          message: `${kind} "${specifier}" reaches infrastructure; fast tests use the fakes in src/testing, and adapter tests go in test/integration/`,
        });
      const rule = layerRule[region];
      if (rule && !bareAllowed(region, specifier))
        found.push({
          file,
          rule,
          message: `${kind} "${specifier}" is not allowed here; ${rules[rule]} (pure allowlist: ${pureAllowlist.join(", ")})`,
        });
      return found;
    },
  );
}

function exportsViolations(workspace: Workspace, tree: Tree): Violation[] {
  const file = `${workspace.dir}/package.json`;
  const { exports } = workspace.manifest;
  if (workspace.kind === "app")
    return exports === undefined
      ? []
      : [
          {
            file,
            rule: "package-exports",
            message: "an app declares no exports; nothing imports an app",
          },
        ];
  const expected: Record<string, string> = {
    ".": "./src/index.ts",
    "./testing": "./src/testing/index.ts",
  };
  const entries =
    typeof exports === "object" && exports !== null && !Array.isArray(exports)
      ? Object.entries(exports)
      : [];
  const wrong = entries.filter(([key, value]) => expected[key] !== value);
  const message = `exports must map "." to "./src/index.ts" and may map "./testing" to "./src/testing/index.ts", nothing else`;
  const found: Violation[] = [];
  if (
    entries.length === 0 ||
    wrong.length > 0 ||
    !entries.some(([key]) => key === ".")
  )
    found.push({ file, rule: "package-exports", message });
  for (const [, target] of entries.filter(
    ([, value]) => typeof value === "string",
  )) {
    const path = posix.normalize(posix.join(workspace.dir, String(target)));
    if (tree[path] === undefined)
      found.push({
        file,
        rule: "package-exports",
        message: `exports points to ${String(target)}, which does not exist`,
      });
  }
  return found;
}

function portsTypesOnly(file: string, source: string): Violation[] {
  const code = transpiler.transformSync(source).trim();
  return code === ""
    ? []
    : [
        {
          file,
          rule: "ports-types-only",
          message:
            "src/ports.ts must compile to nothing: declare ports as types and use `import type`; put values in src/domain",
        },
      ];
}

function resolvesTo(
  file: string,
  imports: readonly Import[],
  target: string,
): boolean {
  return imports.some(({ specifier }) => {
    if (!specifier.startsWith(".")) return false;
    const path = posix.normalize(posix.join(posix.dirname(file), specifier));
    return path.replace(/\.(?:ts|js)$/, "") === target;
  });
}

function portViolations(workspace: Workspace, tree: Tree): Violation[] {
  const portsFile = `${workspace.dir}/src/ports.ts`;
  const source = tree[portsFile];
  if (source === undefined) return [];
  return portsOf(source).flatMap((port) => {
    const name = kebab(port);
    const fake = `${workspace.dir}/src/testing/${name}.fake`;
    const suite = `${workspace.dir}/src/testing/${name}.contract`;
    const fastTest = `${workspace.dir}/test/${name}.contract.test.ts`;
    const integrationTest = `${workspace.dir}/test/integration/${name}.contract.test.ts`;
    const required = [`${fake}.ts`, `${suite}.ts`, fastTest, integrationTest];
    const missing = required.filter((path) => tree[path] === undefined);
    const found: Violation[] = missing.map((path) => ({
      file: portsFile,
      rule: "port-files",
      message: `port ${port} needs ${path}`,
    }));
    const fastSource = tree[fastTest];
    if (fastSource !== undefined) {
      const imports = importsOf(fastSource);
      for (const [target, what] of [
        [suite, "the contract suite"],
        [fake, "the fake"],
      ] as const)
        if (!resolvesTo(fastTest, imports, target))
          found.push({
            file: fastTest,
            rule: "port-tests",
            message: `the fast contract test of ${port} must import ${what} (${target.slice(workspace.dir.length + 1)}.ts)`,
          });
    }
    const integrationSource = tree[integrationTest];
    if (integrationSource !== undefined) {
      const imports = importsOf(integrationSource);
      if (!resolvesTo(integrationTest, imports, suite))
        found.push({
          file: integrationTest,
          rule: "port-tests",
          message: `the integration contract test of ${port} must import the contract suite (${suite.slice(workspace.dir.length + 1)}.ts)`,
        });
      const adapters = `${workspace.dir}/src/adapters/`;
      const reachesAdapter = imports.some(
        ({ specifier, typeOnly }) =>
          !typeOnly &&
          specifier.startsWith(".") &&
          posix
            .normalize(posix.join(posix.dirname(integrationTest), specifier))
            .startsWith(adapters),
      );
      if (!reachesAdapter)
        found.push({
          file: integrationTest,
          rule: "port-tests",
          message: `the integration contract test of ${port} must import a real adapter from src/adapters/`,
        });
    }
    return found;
  });
}

/** Every structure violation in the tree, sorted by file and rule. */
export function checkArchitecture(tree: Tree): Violation[] {
  const workspaces = workspacesOf(tree);
  const tables = [
    ...(tree["packages/fact-log/sql/schema.sql"] ?? "").matchAll(
      /\bcreate\s+table\s+quatilo\.([a-z_][a-z_0-9]*)/gi,
    ),
  ].map((match) => match[1] as string);
  const tableNames = tables.length > 0 ? tables : ["facts", "reader_positions"];
  const factSql = new RegExp(
    `(?:\\b(?:from|join|insert\\s+into|update|delete\\s+from|truncate(?:\\s+table)?|alter\\s+table|drop\\s+table|lock\\s+table|references|copy)\\s+|\\b"?quatilo"?\\s*\\.\\s*)"?(${tableNames.join("|")})"?(?![\\w])`,
    "i",
  );
  const pluginNames = new Set(
    Object.entries(tree).flatMap(([path, content]) => {
      if (!path.endsWith("/package.json")) return [];
      try {
        const manifest = JSON.parse(content);
        return manifest.quatilo?.capability && typeof manifest.name === "string"
          ? [manifest.name as string]
          : [];
      } catch {
        return [];
      }
    }),
  );
  const appNames = new Set(
    workspaces.flatMap((workspace) =>
      workspace.kind === "app" && workspace.manifest.name
        ? [workspace.manifest.name]
        : [],
    ),
  );
  const found = workspaces.flatMap((workspace) => {
    const files = Object.keys(tree).filter(
      (file) => file.startsWith(`${workspace.dir}/`) && codeFile.test(file),
    );
    return [
      ...Object.keys(tree)
        .filter(
          (file) =>
            file.startsWith(`${workspace.dir}/`) &&
            (codeFile.test(file) || file.endsWith(".sql")),
        )
        .flatMap((file): Violation[] => {
          if (
            workspace.dir === "packages/fact-log" ||
            workspace.dir === "apps/dashboard"
          )
            return [];
          const sql = tree[file] ?? "";
          return factSql.test(sql)
            ? [
                {
                  file,
                  rule: "fact-log-tables",
                  message: rules["fact-log-tables"],
                },
              ]
            : [];
        }),
      ...files.flatMap((file): Violation[] => {
        if (!file.startsWith("apps/orchestrator/src/")) return [];
        const source = tree[file] ?? "";
        const adapter =
          /^apps\/orchestrator\/src\/adapters\/(?:capability-plugins|plugin-worker|(?:deploy|flags?|metrics?|experiments?|alerts?)[^/]*-plugin)\.ts$/.test(
            file,
          );
        const invalidImport = importsOf(source, file.endsWith(".tsx")).some(
          ({ specifier }) => {
            if (
              /^apps\/orchestrator\/src\/(?:domain|app)\//.test(file) &&
              specifier.startsWith(".")
            ) {
              const target = posix.normalize(
                posix.join(posix.dirname(file), specifier),
              );
              return (
                target === "apps/orchestrator/src/adapters" ||
                target.startsWith("apps/orchestrator/src/adapters/")
              );
            }
            return (
              !adapter &&
              (specifier === "child_process" ||
                specifier === "node:child_process" ||
                pluginNames.has(packageName(specifier)) ||
                /(?:^|\/)[^/]*plugin[^/]*$/.test(packageName(specifier)))
            );
          },
        );
        if (!invalidImport && (adapter || !usesBunSpawn(source))) return [];
        return [
          {
            file,
            rule: "orchestrator-capability-boundary",
            message: rules["orchestrator-capability-boundary"],
          },
        ];
      }),
      ...files.flatMap((file) => folderViolations(workspace, file)),
      ...files.flatMap((file) =>
        importViolations(workspace, appNames, file, tree[file] ?? ""),
      ),
      ...exportsViolations(workspace, tree),
      ...(tree[`${workspace.dir}/src/ports.ts`] === undefined
        ? []
        : portsTypesOnly(
            `${workspace.dir}/src/ports.ts`,
            tree[`${workspace.dir}/src/ports.ts`] ?? "",
          )),
      ...portViolations(workspace, tree),
    ];
  });
  return found.toSorted(
    (a, b) =>
      a.file.localeCompare(b.file) ||
      a.rule.localeCompare(b.rule) ||
      a.message.localeCompare(b.message),
  );
}

/** The workspace files the checker reads: code and package.json, outside node_modules. */
export async function readTree(root: string): Promise<Tree> {
  const glob = new Bun.Glob(
    "{apps,packages}/*/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,json,sql}",
  );
  const paths = [...glob.scanSync({ cwd: root, dot: true })]
    .map((path) => path.split("\\").join("/"))
    .filter(
      (path) =>
        !path.split("/").includes("node_modules") &&
        (codeFile.test(path) ||
          path.endsWith("/package.json") ||
          path.endsWith(".sql")),
    )
    .toSorted();
  paths.push(
    ...new Bun.Glob("examples/**/package.json").scanSync({ cwd: root }),
  );
  const orchestrator = parseManifest(
    await Bun.file(posix.join(root, "apps/orchestrator/package.json")).text(),
  );
  const dependencies = [
    ...Object.keys(orchestrator?.dependencies ?? {}),
    ...Object.keys(orchestrator?.devDependencies ?? {}),
    ...Object.keys(orchestrator?.optionalDependencies ?? {}),
    ...Object.keys(orchestrator?.peerDependencies ?? {}),
  ];
  for (const name of dependencies) {
    for (const prefix of ["apps/orchestrator/node_modules", "node_modules"]) {
      const path = `${prefix}/${name}/package.json`;
      if (await Bun.file(posix.join(root, path)).exists()) paths.push(path);
    }
  }
  const contents = await Promise.all(
    paths.map((path) => Bun.file(posix.join(root, path)).text()),
  );
  return Object.fromEntries(
    paths.map((path, index) => [path, contents[index] ?? ""]),
  );
}

if (import.meta.main) {
  const root = posix.join(import.meta.dir, "..");
  const violations = checkArchitecture(await readTree(root));
  for (const { file, rule, message } of violations)
    console.error(`${file}: ${rule}: ${message}`);
  if (violations.length > 0) {
    console.error(
      `\narchitecture:check found ${violations.length} violation(s); see docs/architecture/code.md`,
    );
    process.exit(1);
  }
  console.log("architecture:check: every workspace follows the layout");
}

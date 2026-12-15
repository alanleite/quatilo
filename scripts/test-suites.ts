import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative, resolve } from "node:path";

export const isTest = (file: string) =>
  /(?:\.(?:test|spec)|_(?:test|spec)(?:_[^/]*)?)\.[cm]?[jt]sx?$/.test(file);

export const databaseIntegrationFiles = [
  "./apps/dashboard/test/integration/dev-database.contract.test.ts",
  "./apps/dashboard/test/integration/read-only.test.ts",
  "./apps/orchestrator/test/integration/archive-admission.test.ts",
  "./apps/orchestrator/test/integration/content-store.contract.test.ts",
  "./apps/orchestrator/test/integration/facts.contract.test.ts",
  "./apps/orchestrator/test/integration/invalid-history.test.ts",
  "./apps/orchestrator/test/integration/launch-scenarios.test.ts",
  "./apps/orchestrator/test/integration/orchestrator-store.contract.test.ts",
  "./apps/orchestrator/test/integration/work-requests.contract.test.ts",
  "./apps/runner/test/integration/content-store.contract.test.ts",
  "./apps/runner/test/integration/run-events.contract.test.ts",
  "./apps/runner/test/integration/two-runners.test.ts",
  "./apps/runner/test/integration/work-source.contract.test.ts",
  "./apps/studio-web/test/integration/http-contract.test.ts",
  "./apps/studio-web/test/integration/studio-api.contract.test.ts",
  "./apps/studio/test/integration/accounts.test.ts",
  "./apps/studio/test/integration/artifact-events-backfill.test.ts",
  "./apps/studio/test/integration/artifact-events.contract.test.ts",
  "./apps/studio/test/integration/artifact-list-stream.test.ts",
  "./apps/studio/test/integration/authentication.contract.test.ts",
  "./apps/studio/test/integration/concurrency.test.ts",
  "./apps/studio/test/integration/content-store.contract.test.ts",
  "./apps/studio/test/integration/database-users.test.ts",
  "./apps/studio/test/integration/facts.contract.test.ts",
  "./apps/studio/test/integration/rounds.test.ts",
  "./apps/studio/test/integration/session-streams.test.ts",
  "./apps/studio/test/integration/stream-events.test.ts",
  "./apps/studio/test/integration/studio-store.contract.test.ts",
  "./apps/studio/test/integration/work-requests.contract.test.ts",
  "./packages/content-store/test/integration/content-store.contract.test.ts",
  "./packages/content-store/test/integration/transactional-content-write.contract.test.ts",
  "./packages/deploy-plugin/test/integration/deploy-store.contract.test.ts",
  "./packages/fact-log/test/integration/concurrency.test.ts",
  "./packages/fact-log/test/integration/fact-store.contract.test.ts",
  "./packages/fact-log/test/integration/order.test.ts",
  "./packages/fact-log/test/integration/schema.test.ts",
  "./packages/work-queue/test/integration/concurrency.test.ts",
  "./packages/work-queue/test/integration/race.test.ts",
  "./packages/work-queue/test/integration/work-store.contract.test.ts",
  "./scripts/integration/db-prepare.test.ts",
  "./scripts/integration/db-recreate.test.ts",
  "./scripts/integration/init-demo.test.ts",
] as const;

export function classify(files: readonly string[]) {
  return {
    synthetic: files.filter((file) => !file.split("/").includes("integration")),
    integration: files.filter((file) =>
      file.split("/").includes("integration"),
    ),
  };
}

export const selection = (args: readonly string[], files: string[]) =>
  args.some(isTest) ? [] : files;

export function violations(tree: Readonly<Record<string, string>>): string[] {
  const problems: string[] = [];
  const visited = new Set<string>();
  const roots = Object.keys(tree).filter(isTest);
  const visit = (file: string) => {
    if (visited.has(file) || tree[file] === undefined) return;
    visited.add(file);
    const source = tree[file];
    const scanner = new Bun.Transpiler({
      loader: file.endsWith("tsx") ? "tsx" : "ts",
    });
    for (const { path: name } of scanner.scanImports(source)) {
      if (
        /^(?:node:)?(?:net|http|http2|https|dns|dgram|tls)$|^postgres$|dockerode/.test(
          name,
        ) ||
        /(?:^|\/)adapters\//.test(name)
      )
        problems.push(`${file}: infrastructure import`);
      if (name.startsWith(".")) {
        const target = normalize(join(dirname(file), name));
        for (const candidate of [
          target,
          `${target}.ts`,
          `${target}.tsx`,
          join(target, "index.ts"),
        ])
          if (tree[candidate] !== undefined) visit(candidate);
      }
    }
    const code = scanner.transformSync(source);
    const clean = code.replace(
      /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|`(?:\\.|[^`\\])*`/g,
      (value) => {
        if (/^["'`]docker(?:\s|["'`])/.test(value)) return "DOCKER_TOKEN";
        if (value.startsWith("`"))
          return [...value.matchAll(/\$\{([^{}]*)\}/g)]
            .map((match) => match[1])
            .join(" ");
        return '""';
      },
    );
    if (
      /(?:\bfetch|\bWebSocket|\bBun\.(?:serve|connect|listen))\s*\(/.test(clean)
    )
      problems.push(`${file}: network call`);
    if (
      /(?:spawn|exec)\w*\s*\(\s*(?:\{\s*cmd\s*:\s*)?(?:\[\s*)?DOCKER_TOKEN|\$\s*DOCKER_TOKEN/.test(
        clean,
      )
    )
      problems.push(`${file}: Docker call`);
  };
  for (const file of classify(roots).synthetic) visit(file);
  return problems;
}

export function readFiles(root: string): Record<string, string> {
  const tree: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (/\.[cm]?[jt]sx?$/.test(entry.name))
        tree[relative(root, path)] = readFileSync(path, "utf8");
    }
  };
  for (const dir of [".", ".opencode/pstack"]) {
    const path = join(root, dir);
    if (existsSync(path)) walk(path);
  }
  return tree;
}

if (import.meta.main) {
  const root = resolve(import.meta.dir, "..");
  const tree = readFiles(root);
  const errors = violations(tree);
  if (errors.length) {
    console.error(errors.join("\n"));
    process.exit(1);
  }
  const files = Object.keys(tree).filter(isTest);
  const missing = databaseIntegrationFiles.filter(
    (file) => !files.includes(file.slice(2)),
  );
  if (missing.length) {
    console.error(`Database integration files missing: ${missing.join(", ")}`);
    process.exit(1);
  }
  const suites = classify(files);
  console.log(
    `Test files: ${suites.synthetic.length} synthetic, ${suites.integration.length} integration`,
  );
}

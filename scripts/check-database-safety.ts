import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";

export function violations(source: string): boolean {
  const clean = source;
  return (
    /\bdrop(?:\s|\/\*[\s\S]*?\*\/)+(?:schema|database)\b|\btruncate\s+(?!on\b)/i.test(
      clean,
    ) ||
    /\b(?:create|alter|drop)\s+(?:schema|database|table|role|index|trigger|function)\b[^`']*\$\{/i.test(
      clean,
    ) ||
    /(?:from\s*|import\s*\()["'][^"']*scripts\/integration\//.test(clean)
  );
}

function files(root: string, dir: string): string[] {
  return readdirSync(join(root, dir), { withFileTypes: true }).flatMap(
    (entry) => {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) {
        if (
          ["test", "testing", "integration", "node_modules"].includes(
            entry.name,
          )
        )
          return [];
        return files(root, path);
      }
      return /\.(?:[cm]?[jt]sx?|sql)$/.test(entry.name) &&
        !/\.test\.[cm]?[jt]sx?$/.test(entry.name) &&
        !path.startsWith("scripts/synthetic-session/")
        ? [path]
        : [];
    },
  );
}

export function inspect(root: string): string[] {
  const candidates = ["apps", "packages", "scripts"].flatMap((dir) =>
    files(root, dir),
  );
  return candidates.filter((path) => {
    const source = readFileSync(join(root, path), "utf8");
    if (violations(source)) return true;
    if (path.endsWith(".sql")) return false;
    const loader = path.endsWith(".tsx")
      ? "tsx"
      : path.endsWith(".jsx")
        ? "jsx"
        : path.endsWith(".ts") || path.endsWith(".mts") || path.endsWith(".cts")
          ? "ts"
          : "js";
    const imports = new Bun.Transpiler({ loader }).scanImports(
      source.replace(/^#![^\n]*/, ""),
    );
    return imports.some(({ path: name }) => {
      const target = normalize(join(dirname(path), name));
      return (
        name.startsWith(".") &&
        (target.startsWith("scripts/integration/") ||
          target.includes("/test/") ||
          target.includes("/src/testing/"))
      );
    });
  });
}

if (import.meta.main) {
  const root = join(import.meta.dir, "..");
  const errors = inspect(root);
  if (errors.length) {
    console.error(
      `Destructive SQL in product paths: ${errors.map((p) => relative(root, join(root, p))).join(", ")}`,
    );
    process.exit(1);
  }
  console.log("Database safety: product files checked");
}

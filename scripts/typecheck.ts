// Type-checks every workspace that package.json declares, found by expanding
// its "workspaces" globs, and then scripts/. Each workspace must have its own
// tsconfig.json, so a new one is never skipped silently.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = join(import.meta.dir, "..");

/** The workspace folders package.json declares, sorted, plus scripts. */
export function projects(): string[] {
  const { workspaces } = JSON.parse(
    readFileSync(join(root, "package.json"), "utf8"),
  ) as { workspaces: string[] };
  const found = workspaces.flatMap((pattern) =>
    [...new Bun.Glob(`${pattern}/package.json`).scanSync({ cwd: root })].map(
      (manifest) => manifest.slice(0, -"/package.json".length),
    ),
  );
  return [...new Set(found)].sort().concat("scripts");
}

if (import.meta.main) {
  for (const project of projects()) {
    if (!existsSync(join(root, project, "tsconfig.json"))) {
      console.error(`typecheck: ${project} has no tsconfig.json`);
      process.exit(1);
    }
    const result = Bun.spawnSync(["bun", "x", "tsc", "--project", project], {
      cwd: root,
      stdin: "inherit",
      stdout: "inherit",
      stderr: "inherit",
    });
    if (result.exitCode !== 0) process.exit(result.exitCode || 1);
  }
}

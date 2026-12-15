import { existsSync } from "node:fs";

if (existsSync(".git")) {
  const result = Bun.spawnSync([
    "git",
    "config",
    "core.hooksPath",
    ".githooks",
  ]);
  if (result.exitCode !== 0) {
    process.stderr.write(result.stderr);
    process.exit(result.exitCode);
  }
}

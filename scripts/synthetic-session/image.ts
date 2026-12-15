import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pinnedImage } from "../../apps/runner/test/fixtures/requests.ts";

export function compileTarget(architecture: string): string {
  if (architecture === "arm64") return "bun-linux-arm64-musl";
  if (architecture === "amd64") return "bun-linux-x64-musl";
  throw new Error(`unsupported session image architecture: ${architecture}`);
}

export function imageTag(contents: readonly string[]): string {
  const hash = createHash("sha256")
    .update(JSON.stringify(contents))
    .digest("hex");
  return `quatilo-synthetic-session:${hash.slice(0, 24)}`;
}

const root = resolve(import.meta.dir, "../..");
const source = join(root, "apps/runner/test/integration/scripted-provider.ts");
const entry = `#!/bin/sh
set -eu
export SYNTHETIC_UNEXPECTED_LOG=/run/synthetic/unexpected.log
/usr/local/bin/synthetic-provider &
exec opencode "$@"
`;
const dockerfile = `FROM ${pinnedImage}
COPY provider /usr/local/bin/synthetic-provider
COPY entry /usr/local/bin/synthetic-entry
RUN chmod 755 /usr/local/bin/synthetic-provider /usr/local/bin/synthetic-entry && mkdir -p /run/synthetic
ENTRYPOINT ["/usr/local/bin/synthetic-entry"]
`;

function run(command: string, args: string[]): string {
  const result = spawnSync(command, args, { encoding: "utf8" });
  if (result.status !== 0)
    throw new Error(`${command} failed: ${result.stderr || result.stdout}`);
  return result.stdout.trim();
}

export function buildImage(): string {
  const architecture = run("docker", [
    "image",
    "inspect",
    pinnedImage,
    "--format",
    "{{.Architecture}}",
  ]);
  const target = compileTarget(architecture);
  const tag = imageTag([
    pinnedImage,
    Bun.version,
    target,
    entry,
    dockerfile,
    readFileSync(source, "utf8"),
  ]);
  if (spawnSync("docker", ["image", "inspect", tag]).status === 0) return tag;

  const tempRoot = join(root, ".runner-test");
  mkdirSync(tempRoot, { recursive: true });
  const folder = mkdtempSync(join(tempRoot, "synthetic-image-"));
  try {
    writeFileSync(join(folder, "Dockerfile"), dockerfile);
    writeFileSync(join(folder, "entry"), entry);
    run("bun", [
      "build",
      "--compile",
      `--target=${target}`,
      source,
      "--outfile",
      join(folder, "provider"),
    ]);
    run("docker", [
      "build",
      "--network",
      "none",
      "--pull=false",
      "-t",
      tag,
      folder,
    ]);
    return tag;
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

if (import.meta.main) console.log(buildImage());

import { afterAll, beforeAll, expect } from "bun:test";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { pinnedImage, testRunnerName } from "../fixtures/requests.ts";

export const repoRoot = resolve(import.meta.dir, "../../../..");
export const testRoot = join(repoRoot, ".runner-test");
export const realDockerCommand = {
  command: [process.env.QUATILO_REAL_DOCKER ?? "docker"],
  timeoutMs: 60_000,
  runTimeoutMs: 120_000,
};
export const fixtureWorkspace = resolve(
  import.meta.dir,
  "../fixtures/workspace",
);

export const defaultGoModel = "synthetic/go";
export const goModel = defaultGoModel;
export const sessionWorkspace = () => fixtureWorkspace;

const dockerAnswers = (): boolean =>
  spawnSync("docker", ["info", "--format", "{{.ServerVersion}}"]).status === 0;

const imagePresent = (): boolean =>
  spawnSync("docker", ["image", "inspect", pinnedImage]).status === 0;

/** Dummy credentials used only by the container access probe. */
export const providerKeys = ["opencode-go", "openrouter"] as const;

export function credentialsPath(): string {
  const path = process.env.QUATILO_SYNTHETIC_CREDENTIALS ?? "";
  if (
    !process.env.QUATILO_SYNTHETIC_SCOPE ||
    !path.startsWith(`${testRoot}/synthetic-run-`) ||
    !providerKeys.every(
      (key) =>
        existsSync(join(path, key)) &&
        readFileSync(join(path, key), "utf8") === "synthetic-not-a-key\n",
    )
  )
    throw new Error("isolated synthetic test credentials are required");
  return path;
}

export function requirePrerequisites(options: { credentials: boolean }) {
  if (!dockerAnswers())
    throw new Error("Docker does not answer; start it (colima start on macOS)");
  if (!imagePresent())
    throw new Error(
      `The pinned OpenCode image is missing; run bun run runner:image (${pinnedImage})`,
    );
  if (options.credentials) credentialsPath();
}

/** A fresh folder under `.runner-test/` for one test file. */
export function testFolder(name: string): string {
  const folder = join(testRoot, `${name}-${process.pid}`);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  return folder;
}

/**
 * The Runner containers this test process started: those whose Runner name
 * is this process's test name or starts with it, never another test run's
 * or a real Runner's on the machine (spec 006, FR-015).
 */
export const runnerContainers = (): string[] => {
  const run = spawnSync("docker", [
    "ps",
    "--all",
    "--filter",
    "label=quatilo.runner",
    "--format",
    '{{.Label "quatilo.runner"}} {{.Names}}',
  ]);
  return String(run.stdout)
    .split("\n")
    .map((line) => line.trim().split(" "))
    .filter(
      ([runner, name]) =>
        name !== undefined &&
        (runner === testRunnerName ||
          runner?.startsWith(`${testRunnerName}-`) === true),
    )
    .map(([, name]) => name as string);
};

/** Fails the file when it leaves a Runner container or a folder behind. */
export function integrationFile(
  name: string,
  options: { credentials: boolean } | { containers: false },
): { folder: () => string } {
  let folder = "";
  beforeAll(() => {
    if ("credentials" in options) requirePrerequisites(options);
    folder = testFolder(name);
  });
  afterAll(() => {
    const leftContainers = "credentials" in options ? runnerContainers() : [];
    for (const c of leftContainers) spawnSync("docker", ["rm", "--force", c]);
    const leftFiles = existsSync(folder) ? readdirSync(folder) : [];
    rmSync(folder, { recursive: true, force: true });
    expect({ leftContainers, leftFiles }).toEqual({
      leftContainers: [],
      leftFiles: [],
    });
  });
  return { folder: () => folder };
}

// Builders for tests: configurations, specs and run ids unique per test.
import {
  type Cancellation,
  cancellationFrom,
} from "../../src/domain/cancellation.ts";
import { type RunnerConfig, validateConfig } from "../../src/domain/config.ts";
import {
  type ContainerSpec,
  containerSpec,
} from "../../src/domain/container-spec.ts";
import type { RunnerCommand, RunnerOwner } from "../../src/domain/identity.ts";

/**
 * The Runner name of this test process, unique on the machine, so a test's
 * cleanup or leak check never touches another test run's containers, such as
 * another worktree's (spec 006, FR-015).
 */
export const testRunnerName = `test-${process.pid}`;

/** An owner with this process's test name. */
export const testOwner = (
  command: RunnerCommand = "run-step",
  instance = `instance-${process.pid}`,
  name = testRunnerName,
): RunnerOwner => ({ name, instance, command });

/** OpenCode's official image by digest, pulled by `bun run runner:image`. */
export const pinnedImage =
  "ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a";

export const missingImage = `quatilo.invalid/never-pulled@sha256:${"0".repeat(64)}`;

/** The user and group ids of this process, which the container runs as. */
export const currentUser = {
  uid: process.getuid?.() ?? 0,
  gid: process.getgid?.() ?? 0,
};

export const uniqueRunId = (prefix = "t"): string =>
  `${prefix}-${crypto.randomUUID()}`;

export const testConfig = (
  overrides: Partial<Record<keyof RunnerConfig, unknown>> = {},
): RunnerConfig => {
  const config = validateConfig({
    image: pinnedImage,
    runsFolder: "/runs",
    credentialsFolder: "/secrets/ai-providers",
    memoryMiB: 1024,
    cpus: 1,
    processLimit: 256,
    ...overrides,
  });
  if ("kind" in config) throw new Error(config.problems.join("; "));
  return config;
};

export const testSpec = (
  input: Readonly<{
    runId?: string;
    config?: RunnerConfig;
    runFolder: string;
    workspace: string;
    serverPassword?: string;
    owner?: RunnerOwner;
    repositories?: readonly string[];
    repositoriesReadOnly?: boolean;
  }>,
): ContainerSpec => {
  return containerSpec({
    run: { runId: input.runId ?? uniqueRunId(), attempt: 1 },
    owner: input.owner ?? testOwner(),
    config: input.config ?? testConfig(),
    runFolder: input.runFolder,
    workspace: input.workspace,
    serverPassword: input.serverPassword ?? "test-password-0123456789",
    user: currentUser,
    ...(input.repositories === undefined
      ? {}
      : { repositories: input.repositories }),
    ...(input.repositoriesReadOnly === undefined
      ? {}
      : { repositoriesReadOnly: input.repositoriesReadOnly }),
  });
};

/** A cancellation that never arrives. */
export const neverCancelled = (): Cancellation =>
  cancellationFrom(new AbortController().signal);

import { sessionControlPort } from "@quatilo/contracts";
import { repositoriesFilePath, repositoryPath } from "./code.ts";
import type { RunnerConfig } from "./config.ts";
import { ownerLabels, type RunnerOwner } from "./identity.ts";
import { containerName, type RunRef, runName } from "./names.ts";

export const opencodePort = sessionControlPort;

export type Mount = Readonly<{
  source: string;
  target: string;
  readOnly: boolean;
}>;

export type ContainerSpec = Readonly<{
  name: string;
  labels: Readonly<Record<string, string>>;
  image: string;
  /** `uid:gid` of the process that runs the Runner, so its files stay its own. */
  user: string;
  command: readonly string[];
  /** Environment variables, passed to Docker by name so no value shows in a command line. */
  env: Readonly<Record<string, string>>;
  /**
   * Environment variables with no secret, passed with their values, since
   * the docker command's own environment must keep them, such as HOME.
   */
  plainEnv: Readonly<Record<string, string>>;
  workdir: string;
  mounts: readonly Mount[];
  readOnlyRoot: true;
  tmpfs: readonly string[];
  capDrop: "ALL";
  noNewPrivileges: true;
  cpus: number;
  memoryMiB: number;
  processLimit: number;
  port: number;
  preview?: Readonly<{ host: string; ports: readonly number[] }>;
}>;

/**
 * OpenCode configuration that sets the request's context limit on the main
 * session's models, its primary and its fallback, merged over the
 * workspace's through `OPENCODE_CONFIG_CONTENT` (poc-report.md decision 10).
 * OpenCode keeps the model's other limits, such as its output limit.
 */
export function opencodeConfig(
  models: readonly string[],
  contextLimit: number,
): Readonly<Record<string, unknown>> {
  const split = models.map((model) => {
    const at = model.indexOf("/");
    return { provider: model.slice(0, at), id: model.slice(at + 1) };
  });
  const providers = [...new Set(split.map((m) => m.provider))];
  return {
    provider: Object.fromEntries(
      providers.map((provider) => [
        provider,
        {
          models: Object.fromEntries(
            split
              .filter((m) => m.provider === provider)
              .map((m) => [m.id, { limit: { context: contextLimit } }]),
          ),
        },
      ]),
    ),
  };
}

/**
 * The container of one run. Its inputs are checked before the run starts (the
 * configuration and the command refuse relative paths and commas), so a bad
 * one here is a defect.
 */
export function containerSpec(
  input: Readonly<{
    run: RunRef;
    /** Who starts the container, carried in its labels (spec 006, FR-012). */
    owner: RunnerOwner;
    config: RunnerConfig;
    image?: string;
    runFolder: string;
    workspace: string;
    /** A random password for OpenCode's server, new for each run. */
    serverPassword: string;
    /** The user and group ids of the process that runs the Runner. */
    user: Readonly<{ uid: number; gid: number }>;
    /** OpenCode configuration merged over the workspace's, such as the model's context limit. */
    opencodeConfig?: unknown;
    preview?: readonly number[];
    /**
     * A code run's services (spec 015): each working tree is mounted on its
     * own, so the session cannot replace its root, with the file that
     * describes them; the Git data under `git/` is never mounted.
     */
    repositories?: readonly string[];
    repositoriesReadOnly?: boolean;
  }>,
): ContainerSpec {
  for (const path of [
    input.runFolder,
    input.workspace,
    input.config.credentialsFolder,
  ])
    if (!path.startsWith("/") || path.includes(","))
      throw new Error(`a mount source must be absolute with no comma: ${path}`);
  if (input.serverPassword.length < 16)
    throw new Error("the server password must have at least 16 characters");
  const previewHost = input.config.previewHost;
  if (input.preview !== undefined && previewHost === undefined)
    throw new Error("preview ports require a preview host");
  return {
    name: containerName(input.run),
    labels: ownerLabels(input.owner, runName(input.run)),
    image: input.image ?? input.config.image,
    user: `${input.user.uid}:${input.user.gid}`,
    command: ["serve", "--hostname", "0.0.0.0", "--port", String(opencodePort)],
    // OpenCode keeps its data, cache, configuration and state under HOME,
    // which the read-only root leaves nowhere else for another user
    // (research R8).
    plainEnv: { HOME: "/tmp/home" },
    env: {
      OPENCODE_SERVER_PASSWORD: input.serverPassword,
      ...(input.opencodeConfig === undefined
        ? {}
        : { OPENCODE_CONFIG_CONTENT: JSON.stringify(input.opencodeConfig) }),
    },
    workdir: "/run/workspace",
    mounts: [
      {
        source: `${input.runFolder}/versions`,
        target: "/run/versions",
        readOnly: true,
      },
      { source: input.workspace, target: "/run/workspace", readOnly: true },
      {
        source: `${input.runFolder}/input/input.json`,
        target: "/run/input/input.json",
        readOnly: true,
      },
      {
        source: `${input.runFolder}/output`,
        target: "/run/output",
        readOnly: false,
      },
      {
        source: input.config.credentialsFolder,
        target: "/run/secrets/ai-providers",
        readOnly: true,
      },
      ...(input.repositories === undefined
        ? []
        : [
            {
              source: `${input.runFolder}/${repositoriesFilePath}`,
              target: "/run/input/repositories.json",
              readOnly: true,
            },
            ...input.repositories.map((service) => ({
              source: `${input.runFolder}/repos/${service}`,
              target: repositoryPath(service),
              readOnly: input.repositoriesReadOnly ?? false,
            })),
          ]),
    ],
    readOnlyRoot: true,
    tmpfs: ["/tmp"],
    capDrop: "ALL",
    noNewPrivileges: true,
    cpus: input.config.cpus,
    memoryMiB: input.config.memoryMiB,
    processLimit: input.config.processLimit,
    port: opencodePort,
    ...(input.preview === undefined || previewHost === undefined
      ? {}
      : { preview: { host: previewHost, ports: input.preview } }),
  };
}

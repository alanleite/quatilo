import { z } from "zod";

type File = Readonly<{ path: string; content: string }>;

const simulatorMetadata = z.object({
  package: z
    .string()
    .regex(/^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*$/),
  capability: z.string().regex(/^[a-z]+$/),
  version: z.number().int().positive(),
  variables: z.array(z.string().regex(/^[A-Z][A-Z0-9_]*$/)),
});

export const simulatorRegistry = z.object({
  plugins: z.array(simulatorMetadata).min(1),
});

export const simulatorSchema = simulatorMetadata
  .extend({ code: z.string().min(1) })
  .strict();

export type Simulator = Readonly<z.infer<typeof simulatorSchema>>;

export const simulatedNotice =
  "These capability plugins are simulated: they keep their state in files of the demo folder, and nothing real is deployed, flagged, measured or alerted.";

/** The folder beside `workspace` and `credentials` that holds the plugins' state. */
export const demoStateFolder = "demo-state";

const join = (...parts: readonly string[]) =>
  parts.join("/").replace(/\/+/g, "/");

/** Each plugin's variable, for a state folder and the time it was seeded. */
export const simulatorVariables = (state: string, now: string) =>
  ({
    DEPLOY_STATE_DIR: join(state, "deploy"),
    QUATILO_FLAGS_STATE: join(state, "flags"),
    EXPERIMENTS_DIRECTORY: join(state, "experiments"),
    METRICS_SCENARIO_FILE: join(state, "metrics.json"),
    ALERTS_PATH: join(state, "alerts"),
    ALERTS_TIME: now,
  }) as const;

/**
 * The seeded state, relative to the state folder: the flag `checkout` and the
 * metrics `orders`, `errors` and `api-errors` of service `api` in environment
 * `test`, with no observation.
 */
export const simulatorSeeds = (
  now: string,
): Readonly<{ folders: readonly string[]; files: readonly File[] }> => ({
  folders: ["deploy", "flags", "experiments", "alerts"],
  files: [
    {
      path: "flags/inventory.json",
      content: JSON.stringify([{ flag: "checkout", environment: "test" }]),
    },
    {
      path: "metrics.json",
      content: JSON.stringify(
        {
          now,
          resources: ["orders", "errors", "api-errors"].map((metric) => ({
            metric,
            service: "api",
            environment: "test",
          })),
          observations: [],
        },
        null,
        2,
      ),
    },
  ],
});

export function simulatorFiles(
  simulators: readonly Simulator[],
): readonly File[] {
  return simulators.flatMap((simulator) => [
    {
      path: `${simulator.package}/package.json`,
      content: JSON.stringify(
        {
          name: simulator.package,
          description: `Simulated ${simulator.capability} plugin. ${simulatedNotice}`,
          type: "module",
          quatilo: {
            capability: simulator.capability,
            version: simulator.version,
            variables: simulator.variables,
            entry: "index.js",
          },
        },
        null,
        2,
      ),
    },
    { path: `${simulator.package}/index.js`, content: simulator.code },
  ]);
}

/** A path `.env` can hold in double quotes. */
export const envSafe = (path: string) => !/["$\\\r\n]/.test(path);

export const simulatorEnv = (variables: Readonly<Record<string, string>>) =>
  Object.entries(variables)
    .map(([name, value]) => `${name}="${value}"\n`)
    .join("");

const stateReadme = [
  "# Demo state",
  "",
  `\`quatilo init --demo\` created this folder. ${simulatedNotice}`,
  "",
  "- `deploy/`: the deployments the deploy simulator records.",
  "- `flags/inventory.json`: the flags that exist, `checkout` in `test`.",
  "- `experiments/`: the experiments the experiments simulator records.",
  "- `metrics.json`: the metrics that exist, `orders`, `errors` and",
  "  `api-errors` of service `api` in `test`, and their observations, none",
  "  yet.",
  "- `alerts/`: the alerts the alerts simulator records instead of sending.",
  "",
  "The workspace's `.env` points each plugin here. Delete the folder, the",
  "workspace's `node_modules/` and those `.env` lines, and the registry",
  "`plugins/plugins.yaml`, to run with no capability plugin.",
  "",
].join("\n");

/**
 * The files `init --demo` adds to `init`'s, relative to the folder, and the
 * folders it creates; `folder` is absolute, since `.env` names the state
 * folder by its absolute path.
 */
export function demoFiles(
  registry: string,
  simulators: readonly Simulator[],
  folder: string,
  now: string,
): Readonly<{ folders: readonly string[]; files: readonly File[] }> {
  const state = join(folder, demoStateFolder);
  const variables = simulatorVariables(state, now);
  const seeds = simulatorSeeds(now);
  return {
    folders: seeds.folders.map((path) => join(demoStateFolder, path)),
    files: [
      ...simulatorFiles(simulators).map(({ path, content }) => ({
        path: `workspace/node_modules/${path}`,
        content,
      })),
      {
        path: "workspace/.env",
        content: `# ${simulatedNotice}\n${simulatorEnv(variables)}`,
      },
      { path: join(demoStateFolder, "README.md"), content: stateReadme },
      ...seeds.files.map((file) => ({
        path: join(demoStateFolder, file.path),
        content: file.content,
      })),
      {
        path: "workspace/plugins/plugins.yaml",
        content: `# ${simulatedNotice}\n${registry}`,
      },
    ],
  };
}

// The `runner` command's arguments and exit codes (contracts/cli.md, the
// page's "The command"). Unknown arguments, missing values and repeated
// arguments are invalid.
import type { Decision } from "./outcome.ts";

export type CommandArguments = Readonly<{
  config: string;
  step: string;
  workspace: string;
  store: string;
  out: string;
  keep: boolean;
}>;

export type ArgumentsRefused = Readonly<{
  kind: "arguments-refused";
  problems: readonly string[];
}>;

export const isArgumentsRefused = (value: unknown): value is ArgumentsRefused =>
  typeof value === "object" &&
  value !== null &&
  (value as { kind?: unknown }).kind === "arguments-refused";

export const usage =
  "usage: runner run-step --config <config.json> --step <step.json> --workspace <folder> --store <folder> --out <result.json> [--keep]\n       runner serve --config <config.json> --workspace <folder>   (DATABASE_URL names the database)";

const valued = [
  "config",
  "step",
  "workspace",
  "store",
  "out",
  "control",
] as const;
type Valued = (typeof valued)[number];

const isValued = (name: string): name is Valued =>
  (valued as readonly string[]).includes(name);

type Parsed = Readonly<{
  values: Readonly<Partial<Record<Valued, string>>>;
  keep: number;
  problems: readonly string[];
}>;

function parseFlags(args: readonly string[], parsed: Parsed): Parsed {
  const [head, ...rest] = args;
  if (head === undefined) return parsed;
  const name = head.startsWith("--") ? head.slice(2) : null;
  if (name === "keep")
    return parseFlags(rest, { ...parsed, keep: parsed.keep + 1 });
  if (name === null || !isValued(name))
    return parseFlags(rest, {
      ...parsed,
      problems: [...parsed.problems, `unknown argument ${head}`],
    });
  const [value, ...after] = rest;
  if (value === undefined || value === "" || value.startsWith("--"))
    return parseFlags(rest, {
      ...parsed,
      problems: [...parsed.problems, `${head} needs a value`],
    });
  if (parsed.values[name] !== undefined)
    return parseFlags(after, {
      ...parsed,
      problems: [...parsed.problems, `${head} is repeated`],
    });
  return parseFlags(after, {
    ...parsed,
    values: { ...parsed.values, [name]: value },
  });
}

export function parseArguments(
  argv: readonly string[],
): CommandArguments | ArgumentsRefused {
  const [command, ...rest] = argv;
  if (command !== "run-step")
    return {
      kind: "arguments-refused",
      problems: [
        command === undefined
          ? "missing command run-step"
          : `unknown command ${command}`,
      ],
    };
  const parsed = parseFlags(rest, { values: {}, keep: 0, problems: [] });
  const missing = (["config", "step", "workspace", "store", "out"] as const)
    .filter((name) => parsed.values[name] === undefined)
    .filter(
      (name) =>
        !parsed.problems.some((p) => p.startsWith(`--${name} needs a value`)),
    )
    .map((name) => `--${name} is missing`);
  const problems = [
    ...parsed.problems,
    ...(parsed.values.control === undefined
      ? []
      : ["unknown argument --control"]),
    ...(parsed.keep > 1 ? ["--keep is repeated"] : []),
    ...missing,
  ];
  if (problems.length > 0) return { kind: "arguments-refused", problems };
  const { config, step, workspace, store, out } = parsed.values as Record<
    Valued,
    string
  >;
  return { config, step, workspace, store, out, keep: parsed.keep === 1 };
}

/** How a `run-step` command ended. */
export type CommandEnd =
  /** The arguments, configuration or request are invalid; nothing ran. */
  | Readonly<{ kind: "refused"; problems: readonly string[] }>
  /**
   * The run ended and its result is written; `kept` is the run folder's path
   * with `--keep`; `defect` is the reason of an error a port threw.
   */
  | Readonly<{
      kind: "written";
      decision: Decision;
      kept?: string;
      defect?: string;
      /** The run folder that could not be deleted. */
      folderLeft?: string;
    }>
  /** The run started but its result could not be written. */
  | Readonly<{
      kind: "not-written";
      reason: string;
      kept?: string;
      folderLeft?: string;
    }>;

export function exitCode(end: CommandEnd): 0 | 1 | 2 | 3 {
  switch (end.kind) {
    case "refused":
      return 2;
    case "not-written":
      return 3;
    case "written":
      return end.decision.outcome === "succeeded" ? 0 : 1;
  }
}

/** The `serve` command's arguments (spec 005, contracts/cli.md). */
export type ServeArguments = Readonly<{
  config: string;
  workspace: string;
  control?: string;
}>;

export function parseServeArguments(
  argv: readonly string[],
): ServeArguments | ArgumentsRefused {
  const [command, ...rest] = argv;
  if (command !== "serve")
    return { kind: "arguments-refused", problems: ["missing command serve"] };
  const parsed = parseFlags(rest, { values: {}, keep: 0, problems: [] });
  const extra = (["step", "store", "out"] as const)
    .filter((name) => parsed.values[name] !== undefined)
    .map((name) => `unknown argument --${name}`);
  const missing = (["config", "workspace"] as const)
    .filter((name) => parsed.values[name] === undefined)
    .filter(
      (name) =>
        !parsed.problems.some((p) => p.startsWith(`--${name} needs a value`)),
    )
    .map((name) => `--${name} is missing`);
  const problems = [
    ...parsed.problems,
    ...(parsed.keep > 0 ? ["unknown argument --keep"] : []),
    ...extra,
    ...missing,
  ];
  if (problems.length > 0) return { kind: "arguments-refused", problems };
  return {
    config: parsed.values.config as string,
    workspace: parsed.values.workspace as string,
    ...(parsed.values.control === undefined
      ? {}
      : { control: parsed.values.control }),
  };
}

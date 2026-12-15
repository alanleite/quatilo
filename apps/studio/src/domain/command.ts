// Studio's command line (specs/007-studio/contracts/cli.md, "Studio's own
// commands").
import { usernamePattern } from "./workspace.ts";

export const usage = [
  "usage: studio serve --workspace <folder> [--port <n>]",
  "       studio user-add <username> --workspace <folder> [--first]",
  "       studio user-password <username> --workspace <folder>",
].join("\n");

export type Command =
  | Readonly<{ command: "serve"; workspace: string; port: number }>
  | Readonly<{
      command: "user-add" | "user-password";
      workspace: string;
      username: string;
      /** user-add only: create the account only when Studio has none. */
      first?: true;
    }>;

export type ArgumentsRefused = Readonly<{
  kind: "arguments-refused";
  problems: readonly string[];
}>;

export const isArgumentsRefused = (v: unknown): v is ArgumentsRefused =>
  typeof v === "object" &&
  v !== null &&
  (v as { kind?: unknown }).kind === "arguments-refused";

const refused = (...problems: string[]): ArgumentsRefused => ({
  kind: "arguments-refused",
  problems,
});

export const defaultPort = 4310;

/** Options `--name value` after the positional arguments; each once. */
function options(
  args: readonly string[],
  allowed: readonly string[],
): Readonly<{
  values: ReadonlyMap<string, string>;
  problems: readonly string[];
}> {
  const pairs = args.flatMap((arg, i) =>
    arg.startsWith("--") ? [[arg, args[i + 1]] as const] : [],
  );
  const positional = args.filter(
    (arg, i) => !arg.startsWith("--") && !args[i - 1]?.startsWith("--"),
  );
  const names = pairs.map(([name]) => name);
  const problems = [
    ...positional.map((p) => `unexpected argument ${p}`),
    ...pairs.flatMap(([name, value]) => [
      ...(allowed.includes(name) ? [] : [`unknown option ${name}`]),
      ...(value === undefined || value.startsWith("--")
        ? [`${name} needs a value`]
        : []),
    ]),
    ...names
      .filter((n, i) => names.indexOf(n) !== i)
      .map((n) => `${n} is given twice`),
  ];
  return {
    values: new Map(pairs.map(([n, v]) => [n, v ?? ""])),
    problems,
  };
}

export function parseCommand(
  argv: readonly string[],
): Command | ArgumentsRefused {
  const [command, ...rest] = argv;
  if (command === "serve") {
    const parsed = options(rest, ["--workspace", "--port"]);
    const workspace = parsed.values.get("--workspace");
    const portText = parsed.values.get("--port");
    const port = portText === undefined ? defaultPort : Number(portText);
    const problems = [
      ...parsed.problems,
      ...(workspace ? [] : ["--workspace is required"]),
      ...(Number.isInteger(port) && port > 0 && port < 65536
        ? []
        : ["--port must be a port number"]),
    ];
    return problems.length > 0
      ? refused(...problems)
      : { command, workspace: workspace as string, port };
  }
  if (command === "user-add" || command === "user-password") {
    const [username, ...more] = rest;
    const firsts = more.filter((arg) => arg === "--first");
    const parsed = options(
      more.filter((arg) => arg !== "--first"),
      ["--workspace"],
    );
    const workspace = parsed.values.get("--workspace");
    const problems = [
      ...parsed.problems,
      ...(username !== undefined && usernamePattern.test(username)
        ? []
        : [
            "a username is required: 1 to 64 of a-z, 0-9, '.', '_' and '-', starting with a letter or digit",
          ]),
      ...(workspace ? [] : ["--workspace is required"]),
      ...(firsts.length > 1 ? ["--first is given twice"] : []),
      ...(firsts.length > 0 && command !== "user-add"
        ? ["--first applies only to user-add"]
        : []),
    ];
    return problems.length > 0
      ? refused(...problems)
      : {
          command,
          workspace: workspace as string,
          username: username as string,
          ...(firsts.length > 0 ? { first: true as const } : {}),
        };
  }
  return refused(`unknown command ${command ?? "(none)"}`);
}

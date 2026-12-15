// The `orchestrator` command's arguments: `serve --workspace <folder>`.

export const usage = "usage: orchestrator serve --workspace <folder>";

export type Command = Readonly<{ command: "serve"; workspace: string }>;

export type ArgumentsRefused = Readonly<{
  kind: "arguments-refused";
  problems: readonly string[];
}>;

export const isArgumentsRefused = (
  value: Command | ArgumentsRefused,
): value is ArgumentsRefused => "kind" in value;

const refused = (problems: readonly string[]): ArgumentsRefused => ({
  kind: "arguments-refused",
  problems,
});

export function parseCommand(
  argv: readonly string[],
): Command | ArgumentsRefused {
  const [command, ...rest] = argv;
  if (command !== "serve")
    return refused([
      command === undefined
        ? "a command is needed"
        : `unknown command ${command}`,
    ]);
  const [flag, workspace, ...extra] = rest;
  if (flag === undefined) return refused(["--workspace is required"]);
  if (flag !== "--workspace") return refused([`unknown argument ${flag}`]);
  if (workspace === undefined) return refused(["--workspace needs a value"]);
  if (extra.length > 0)
    return refused(extra.map((arg) => `unknown argument ${arg}`));
  return { command: "serve", workspace };
}

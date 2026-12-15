// The web app's command line (specs/008-studio-web/contracts/web.md).

export const usage =
  "usage: studio-web serve --studio <url> [--host <address>] [--port <n>] [--workspace <folder>]";

export type Command = Readonly<{
  command: "serve";
  studio: string;
  host: string;
  port: number;
  workspace?: string;
}>;

export type ArgumentsRefused = Readonly<{
  kind: "arguments-refused";
  problems: readonly string[];
}>;

export const isArgumentsRefused = (v: unknown): v is ArgumentsRefused =>
  typeof v === "object" &&
  v !== null &&
  (v as { kind?: unknown }).kind === "arguments-refused";

const refused = (problems: readonly string[]): ArgumentsRefused => ({
  kind: "arguments-refused",
  problems: [...problems, usage],
});

const allowed = ["--studio", "--host", "--port", "--workspace"];

const isUrl = (text: string): boolean => {
  try {
    const url = new URL(text);
    return url.protocol === "http:" || url.protocol === "https:";
  } catch {
    return false;
  }
};

export function parseCommand(
  argv: readonly string[],
): Command | ArgumentsRefused {
  const [first, ...rest] = argv;
  if (first !== "serve")
    return refused([`unknown command ${first ?? "(none)"}`]);
  const isName = (a: string | undefined) => a?.startsWith("--") ?? false;
  const pairs = rest.flatMap((arg, i) =>
    isName(arg) ? [[arg, rest[i + 1]] as const] : [],
  );
  const positional = rest.filter(
    (arg, i) => !isName(arg) && !isName(rest[i - 1]),
  );
  const names = pairs.map(([n]) => n);
  const values = new Map(pairs.map(([n, v]) => [n, v ?? ""]));
  const studio = values.get("--studio");
  const host = values.get("--host") ?? "127.0.0.1";
  const portText = values.get("--port") ?? "4320";
  const port = /^\d+$/.test(portText) ? Number(portText) : Number.NaN;
  const problems = [
    ...pairs.flatMap(([name, value]) => [
      ...(allowed.includes(name) ? [] : [`unknown option ${name}`]),
      ...(value === undefined || isName(value)
        ? [`${name} needs a value`]
        : []),
    ]),
    ...names
      .filter((n, i) => names.indexOf(n) !== i)
      .map((n) => `${n} is given twice`),
    ...positional.map((p) => `unexpected argument ${p}`),
    ...(studio === undefined
      ? ["--studio is required"]
      : isUrl(studio)
        ? []
        : ["--studio must be an http:// or https:// URL"]),
    ...(host === "" ? ["--host needs a value"] : []),
    ...(Number.isInteger(port) && port > 0 && port < 65536
      ? []
      : ["--port must be a port number"]),
  ];
  return problems.length > 0
    ? refused(problems)
    : {
        command: "serve",
        studio: (studio as string).replace(/\/+$/, ""),
        host,
        port,
        ...(values.has("--workspace")
          ? { workspace: values.get("--workspace") }
          : {}),
      };
}

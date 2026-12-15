// The `quatilo` command line (specs/007-studio/contracts/cli.md).

import { previewHostAddress } from "@quatilo/contracts";
import {
  type OptionalProgram,
  releaseRepositoryName,
  serviceHosts,
} from "./installation-settings";
import { defaultLines, maximumLines } from "./lifecycle.ts";
import { type Channel, channels, isReleaseTag } from "./version";

export const usage = [
  "usage: quatilo init <folder> [--demo]",
  "       quatilo up [--workspace <folder>] [--credentials <folder>] [--data <folder>] [--port <n>] [--database-port <n>] [--web-port <n>] [--web-host <address>] [--no-studio-web]",
  "       quatilo user add <username> [--data <folder>]",
  "       quatilo user password <username> [--data <folder>]",
  "       quatilo upgrade [--data <folder>] [--from <folder> | --channel stable|test | --version <vX.Y.Z|release-<commit>>] [--studio-web off] [--force]",
  "       quatilo install [--workspace <folder>] [--credentials <folder>] [--data <folder>] [--port <n>] [--database-port <n>] [--web-port <n>] [--web-host <address>] [--dashboard-port <n>] [--no-studio-web] [--preview-host <private-ipv4>] [--release-repository <owner/repo>]",
  "       quatilo configure [--data <folder>] [--preview-host <private-ipv4>] [--release-repository <owner/repo>]",
  "       quatilo configure [--data <folder>] --studio-web off|on [--web-host <address>] [--web-port <n>]",
  "       quatilo doctor [--data <folder>] [--workspace <folder> --credentials <folder>] [--port <n>] [--database-port <n>] [--web-port <n>] [--web-host <address>] [--pull]",
  "       quatilo status [--data <folder>]",
  "       quatilo logs <service> [--data <folder>] [--follow] [--lines <n>]",
  "       quatilo uninstall [--data <folder>]",
  "       quatilo --version",
].join("\n");

export const defaults = {
  port: 4310,
  databasePort: 55433,
  webPort: 4320,
  webHost: "127.0.0.1",
  dashboardPort: 4360,
} as const;

export type Command =
  | Readonly<{ command: "init"; folder: string; demo: boolean; data: null }>
  | Readonly<{
      command: "up" | "install";
      /** null: `./workspace` when the current folder holds both folders. */
      workspace: string | null;
      credentials: string | null;
      data: string | null;
      port: number;
      databasePort: number;
      webPort: number;
      webHost: string;
      dashboardPort?: number;
      /** Whether the Studio web app runs; `--no-studio-web` turns it off. */
      studioWeb: boolean;
      previewHost?: string;
      releaseRepository?: string;
    }>
  | Readonly<{
      command: "user-add" | "user-password";
      username: string;
      data: string | null;
    }>
  | Readonly<{
      command: "upgrade";
      data: string | null;
      from: string | null;
      force: boolean;
      /** Follow this channel from now on; absent keeps the installation's. */
      channel?: Channel;
      /** Install exactly this release: `vX.Y.Z` or `release-<commit>`. */
      version?: string;
      /** `--studio-web off`: turn the Studio web app off before any service changes. */
      studioWebOff?: true;
    }>
  | Readonly<{ command: "version" }>
  | Readonly<{
      command: "configure";
      data: string | null;
      previewHost?: string;
      releaseRepository?: string;
      /** Turns the Studio web app off or on, at a given address when on. */
      service?: Readonly<{
        program: OptionalProgram;
        state: "on" | "off";
        host?: string;
        port?: number;
      }>;
    }>
  | Readonly<{
      command: "doctor";
      data: string | null;
      workspace: string | null;
      credentials: string | null;
      /** Null when not given: the installation's port, else the default. */
      port: number | null;
      databasePort: number | null;
      webPort: number | null;
      webHost: string | null;
      pull: boolean;
    }>
  | Readonly<{ command: "status"; data: string | null }>
  | Readonly<{ command: "rotate-logs"; data: string | null }>
  | Readonly<{
      command: "logs";
      data: string | null;
      service: string;
      lines: number;
      follow: boolean;
    }>
  | Readonly<{
      command: "uninstall";
      data: string | null;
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

function options(
  args: readonly string[],
  allowed: readonly string[],
  flags: readonly string[] = [],
): Readonly<{
  values: ReadonlyMap<string, string>;
  positional: readonly string[];
  problems: readonly string[];
}> {
  const isName = (a: string | undefined) => a?.startsWith("--") ?? false;
  const pairs = args.flatMap((arg, i) =>
    isName(arg) ? [[arg, flags.includes(arg) ? "" : args[i + 1]] as const] : [],
  );
  const positional = args.filter(
    (arg, i) =>
      !isName(arg) &&
      (!isName(args[i - 1]) || flags.includes(args[i - 1] ?? "")),
  );
  const names = pairs.map(([n]) => n);
  return {
    values: new Map(pairs.map(([n, v]) => [n, v ?? ""])),
    positional,
    problems: [
      ...pairs.flatMap(([name, value]) => [
        ...(allowed.includes(name) || flags.includes(name)
          ? []
          : [`unknown option ${name}`]),
        ...(value === undefined || isName(value)
          ? [`${name} needs a value`]
          : []),
      ]),
      ...names
        .filter((n, i) => names.indexOf(n) !== i)
        .map((n) => `${n} is given twice`),
    ],
  };
}

const portOf = (
  text: string | undefined,
  fallback: number,
  name: string,
): Readonly<{ port: number }> | Readonly<{ problem: string }> => {
  const port = text === undefined ? fallback : Number(text);
  return Number.isInteger(port) && port > 0 && port < 65536
    ? { port }
    : { problem: `${name} must be a port number` };
};

const usernamePattern = /^[a-z0-9][a-z0-9._-]{0,63}$/;

const previewHostProblems = (value: string | undefined): readonly string[] =>
  value === undefined || previewHostAddress.safeParse(value).success
    ? []
    : ["--preview-host must be a private IPv4 address (RFC 1918)"];

const releaseRepositoryProblems = (value: string | undefined) =>
  value === undefined || releaseRepositoryName.safeParse(value).success
    ? []
    : ["--release-repository must be a GitHub owner/repo"];

export function parseCommand(
  argv: readonly string[],
): Command | ArgumentsRefused {
  const [first, second, ...rest] = argv;
  if (first === "status" || first === "uninstall" || first === "logs") {
    const parsed = options(
      argv.slice(1),
      first === "logs" ? ["--data", "--lines"] : ["--data"],
      first === "logs" ? ["--follow", "--rotate"] : [],
    );
    const data = parsed.values.get("--data") ?? null;
    const rotate = parsed.values.has("--rotate");
    const follow = parsed.values.has("--follow");
    const lineOption = parsed.values.get("--lines");
    const lines = lineOption === undefined ? defaultLines : Number(lineOption);
    const [service, ...extra] = parsed.positional;
    const problems = [
      ...parsed.problems,
      ...(data === "" ? ["--data needs a value"] : []),
      ...(first === "logs" && !rotate
        ? [
            ...(service && /^[a-z][a-z-]*$/.test(service)
              ? []
              : ["logs needs a service name"]),
            ...extra.map((value) => `unexpected argument ${value}`),
          ]
        : parsed.positional.map((value) => `unexpected argument ${value}`)),
      ...(rotate && (follow || lineOption !== undefined)
        ? ["--rotate only accepts --data"]
        : []),
      ...(lineOption !== undefined &&
      (!/^[0-9]+$/.test(lineOption) || lines < 1 || lines > maximumLines)
        ? [`--lines must be a whole number from 1 to ${maximumLines}`]
        : []),
    ];
    if (problems.length) return refused(problems);
    if (first !== "logs") return { command: first, data };
    if (rotate) return { command: "rotate-logs", data };
    return { command: "logs", data, service: service as string, lines, follow };
  }
  if (first === "--version")
    return argv.length === 1
      ? { command: "version" }
      : refused(argv.slice(1).map((value) => `unexpected argument ${value}`));
  if (first === "configure") {
    const parsed = options(argv.slice(1), [
      "--data",
      "--preview-host",
      "--release-repository",
      "--studio-web",
      "--web-host",
      "--web-port",
    ]);
    const data = parsed.values.get("--data") ?? null;
    const previewHost = parsed.values.get("--preview-host");
    const releaseRepository = parsed.values.get("--release-repository");
    const studioWeb = parsed.values.get("--studio-web");
    const host = parsed.values.get("--web-host");
    const portText = parsed.values.get("--web-port");
    const port =
      portText === undefined ? undefined : portOf(portText, 0, "--web-port");
    const problems = [
      ...parsed.problems,
      ...parsed.positional.map((value) => `unexpected argument ${value}`),
      ...(data === "" ? ["--data needs a value"] : []),
      ...previewHostProblems(previewHost),
      ...releaseRepositoryProblems(releaseRepository),
      ...(studioWeb === undefined || studioWeb === "on" || studioWeb === "off"
        ? []
        : ["--studio-web must be on or off"]),
      ...(studioWeb !== undefined &&
      (previewHost !== undefined || releaseRepository !== undefined)
        ? [
            "give --studio-web and the other settings in separate configure runs",
          ]
        : []),
      ...((host !== undefined || port !== undefined) && studioWeb !== "on"
        ? ["--web-host and --web-port need --studio-web on"]
        : []),
      ...(host === undefined ||
      (serviceHosts as readonly string[]).includes(host)
        ? []
        : [`--web-host must be one of ${serviceHosts.join(", ")}`]),
      ...(port && "problem" in port ? [port.problem] : []),
    ];
    return problems.length
      ? refused(problems)
      : {
          command: "configure",
          data,
          ...(previewHost === undefined ? {} : { previewHost }),
          ...(releaseRepository === undefined ? {} : { releaseRepository }),
          ...(studioWeb === "on" || studioWeb === "off"
            ? {
                service: {
                  program: "studio-web",
                  state: studioWeb,
                  ...(host === undefined ? {} : { host }),
                  ...(port && "port" in port ? { port: port.port } : {}),
                },
              }
            : {}),
        };
  }
  if (first === "doctor") {
    const args = argv.slice(1);
    const pull = args.filter((arg) => arg === "--pull");
    const parsed = options(
      args.filter((arg) => arg !== "--pull"),
      [
        "--data",
        "--workspace",
        "--credentials",
        "--port",
        "--database-port",
        "--web-port",
        "--web-host",
      ],
    );
    const given = (name: string) => {
      const text = parsed.values.get(name);
      return text === undefined ? null : portOf(text, 0, name);
    };
    const ports = {
      port: given("--port"),
      databasePort: given("--database-port"),
      webPort: given("--web-port"),
    };
    const numbers = Object.values(ports).flatMap((entry) =>
      entry && "port" in entry ? [entry.port] : [],
    );
    const workspace = parsed.values.get("--workspace") ?? null;
    const credentials = parsed.values.get("--credentials") ?? null;
    const problems = [
      ...parsed.problems,
      ...parsed.positional.map((value) => `unexpected argument ${value}`),
      ...(pull.length > 1 ? ["--pull is given twice"] : []),
      ...args.flatMap((arg, index) =>
        arg.startsWith("--") && args[index + 1] === "--pull"
          ? [`${arg} needs a value`]
          : [],
      ),
      ...[...parsed.values]
        .filter(([, value]) => value === "")
        .map(([name]) => `${name} needs a value`),
      ...((workspace === null) !== (credentials === null)
        ? ["--workspace and --credentials are given together"]
        : []),
      ...Object.values(ports).flatMap((entry) =>
        entry && "problem" in entry ? [entry.problem] : [],
      ),
      ...(new Set(numbers).size !== numbers.length
        ? ["--port, --database-port and --web-port must differ"]
        : []),
    ];
    const portValue = (entry: (typeof ports)["port"]) =>
      entry && "port" in entry ? entry.port : null;
    return problems.length
      ? refused([...new Set(problems)])
      : {
          command: "doctor",
          data: parsed.values.get("--data") ?? null,
          workspace,
          credentials,
          port: portValue(ports.port),
          databasePort: portValue(ports.databasePort),
          webPort: portValue(ports.webPort),
          webHost: parsed.values.get("--web-host") ?? null,
          pull: pull.length === 1,
        };
  }
  if (first === "upgrade") {
    const args = argv.slice(1);
    const force = args.filter((arg) => arg === "--force");
    const parsed = options(
      args.filter((arg) => arg !== "--force"),
      ["--data", "--from", "--channel", "--version", "--studio-web"],
    );
    const channel = parsed.values.get("--channel");
    const version = parsed.values.get("--version");
    const from = parsed.values.get("--from");
    const studioWeb = parsed.values.get("--studio-web");
    const problems = [
      ...parsed.problems,
      ...parsed.positional.map((value) => `unexpected argument ${value}`),
      ...(force.length > 1 ? ["--force is given twice"] : []),
      ...(args.some(
        (arg, index) => arg === "--data" && args[index + 1] === "--force",
      )
        ? ["--data needs a value"]
        : []),
      ...(args.some(
        (arg, index) =>
          arg === "--from" &&
          (args[index + 1] === "--force" || args[index + 1] === ""),
      )
        ? ["--from needs a value"]
        : []),
      ...args.flatMap((arg, index) =>
        (arg === "--channel" ||
          arg === "--version" ||
          arg === "--studio-web") &&
        args[index + 1] === "--force"
          ? [`${arg} needs a value`]
          : [],
      ),
      ...(channel !== undefined &&
      !(channels as readonly string[]).includes(channel)
        ? ["--channel must be stable or test"]
        : []),
      ...(version !== undefined && !isReleaseTag(version)
        ? ["--version must be vMAJOR.MINOR.PATCH or release-<commit>"]
        : []),
      ...(channel !== undefined && version !== undefined
        ? ["--channel and --version cannot be given together"]
        : []),
      ...(from !== undefined && (channel !== undefined || version !== undefined)
        ? ["--from installs its bundle; it takes no --channel or --version"]
        : []),
      ...(studioWeb === undefined ||
      studioWeb === "off" ||
      studioWeb === "--force"
        ? []
        : ["upgrade accepts only --studio-web off"]),
    ];
    return problems.length > 0
      ? refused([...new Set(problems)])
      : {
          command: "upgrade",
          data: parsed.values.get("--data") ?? null,
          from: from ?? null,
          force: force.length === 1,
          ...(channel === undefined ? {} : { channel: channel as Channel }),
          ...(version === undefined ? {} : { version }),
          ...(studioWeb === "off" ? { studioWebOff: true as const } : {}),
        };
  }
  if (first === "up" || first === "install") {
    const args = argv.slice(1);
    const flags = ["--no-studio-web"];
    const count = (flag: string) => args.filter((arg) => arg === flag).length;
    const noWeb = count("--no-studio-web");
    const parsed = options(
      args.filter((arg) => !flags.includes(arg)),
      [
        "--workspace",
        "--credentials",
        "--data",
        "--port",
        "--database-port",
        "--web-port",
        "--web-host",
        ...(first === "install"
          ? ["--preview-host", "--dashboard-port", "--release-repository"]
          : []),
      ],
    );
    const port = portOf(parsed.values.get("--port"), defaults.port, "--port");
    const databasePort = portOf(
      parsed.values.get("--database-port"),
      defaults.databasePort,
      "--database-port",
    );
    const webPort = portOf(
      parsed.values.get("--web-port"),
      defaults.webPort,
      "--web-port",
    );
    const dashboardPort =
      first === "install"
        ? portOf(
            parsed.values.get("--dashboard-port"),
            defaults.dashboardPort,
            "--dashboard-port",
          )
        : null;
    const webHost = parsed.values.get("--web-host") ?? defaults.webHost;
    const previewHost = parsed.values.get("--preview-host");
    const releaseRepository = parsed.values.get("--release-repository");
    const workspace = parsed.values.get("--workspace");
    const credentials = parsed.values.get("--credentials");
    const problems = [
      ...parsed.problems,
      ...parsed.positional.map((p) => `unexpected argument ${p}`),
      ...flags.flatMap((flag) =>
        count(flag) > 1 ? [`${flag} is given twice`] : [],
      ),
      ...args.flatMap((arg, index) =>
        arg.startsWith("--") &&
        !flags.includes(arg) &&
        flags.includes(args[index + 1] ?? "")
          ? [`${arg} needs a value`]
          : [],
      ),
      ...previewHostProblems(previewHost),
      ...releaseRepositoryProblems(releaseRepository),
      ...(workspace === "" ? ["--workspace needs a value"] : []),
      ...(credentials === "" ? ["--credentials needs a value"] : []),
      ...("problem" in port ? [port.problem] : []),
      ...("problem" in databasePort ? [databasePort.problem] : []),
      ...("port" in port &&
      "port" in databasePort &&
      port.port === databasePort.port
        ? ["--port and --database-port must differ"]
        : []),
      ...("problem" in webPort ? [webPort.problem] : []),
      ...(noWeb === 0 &&
      "port" in webPort &&
      [
        "port" in port ? port.port : null,
        "port" in databasePort ? databasePort.port : null,
      ].includes(webPort.port)
        ? ["--web-port must differ from --port and --database-port"]
        : []),
      ...(dashboardPort && "problem" in dashboardPort
        ? [dashboardPort.problem]
        : dashboardPort &&
            [port, databasePort, ...(noWeb === 0 ? [webPort] : [])].some(
              (other) => "port" in other && other.port === dashboardPort.port,
            )
          ? ["--dashboard-port must differ from the other ports"]
          : []),
    ];
    if (
      problems.length > 0 ||
      "problem" in port ||
      "problem" in databasePort ||
      "problem" in webPort
    )
      return refused(problems);
    return {
      command: first,
      workspace: workspace ?? null,
      credentials: credentials ?? null,
      data: parsed.values.get("--data") ?? null,
      port: port.port as number,
      databasePort: databasePort.port as number,
      webPort: webPort.port as number,
      webHost,
      ...(dashboardPort && "port" in dashboardPort
        ? { dashboardPort: dashboardPort.port }
        : {}),
      studioWeb: noWeb === 0,
      ...(previewHost === undefined ? {} : { previewHost }),
      ...(releaseRepository === undefined ? {} : { releaseRepository }),
    };
  }
  if (first === "init") {
    const args = argv.slice(1);
    const demo = args.filter((arg) => arg === "--demo");
    const parsed = options(
      args.filter((arg) => arg !== "--demo"),
      [],
    );
    const [folder, ...extra] = parsed.positional;
    const problems = [
      ...parsed.problems,
      ...(demo.length > 1 ? ["--demo is given twice"] : []),
      ...extra.map((p) => `unexpected argument ${p}`),
      ...(folder ? [] : ["init needs the folder to create"]),
    ];
    return problems.length > 0
      ? refused(problems)
      : {
          command: "init",
          folder: folder as string,
          demo: demo.length === 1,
          data: null,
        };
  }
  if (first === "user" && (second === "add" || second === "password")) {
    const parsed = options(rest, ["--data"]);
    const [username, ...extra] = parsed.positional;
    const problems = [
      ...parsed.problems,
      ...extra.map((p) => `unexpected argument ${p}`),
      ...(username !== undefined && usernamePattern.test(username)
        ? []
        : [
            "a username is required: 1 to 64 of a-z, 0-9, '.', '_' and '-', starting with a letter or digit",
          ]),
    ];
    return problems.length > 0
      ? refused(problems)
      : {
          command: second === "add" ? "user-add" : "user-password",
          username: username as string,
          data: parsed.values.get("--data") ?? null,
        };
  }
  return refused([
    `unknown command ${[first, second].filter(Boolean).join(" ") || "(none)"}`,
  ]);
}

/**
 * The workspace and credentials folders of `up` and `install`: each flag as
 * given, otherwise `./workspace` and `./credentials` when the current folder
 * holds both (specs/094-cli-init, FR-007).
 */
export function folders(
  given: Readonly<{ workspace: string | null; credentials: string | null }>,
  currentHoldsBoth: boolean,
): Readonly<{ workspace: string; credentials: string }> | ArgumentsRefused {
  const workspace = given.workspace ?? (currentHoldsBoth ? "workspace" : null);
  const credentials =
    given.credentials ?? (currentHoldsBoth ? "credentials" : null);
  const problems = [
    ...(workspace === null
      ? [
          "--workspace is required outside a folder holding workspace and credentials",
        ]
      : []),
    ...(credentials === null
      ? [
          "--credentials is required outside a folder holding workspace and credentials",
        ]
      : []),
  ];
  return workspace !== null && credentials !== null
    ? { workspace, credentials }
    : refused(problems);
}

/** A path as one word a shell reads back unchanged: single-quoted unless it holds only plain characters. */
export const shellWord = (path: string) =>
  /^[A-Za-z0-9_./-]+$/.test(path) ? path : `'${path.replaceAll("'", `'\\''`)}'`;

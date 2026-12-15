// `quatilo up` (specs/007-studio/contracts/cli.md): checks everything before
// starting anything, then starts PostgreSQL, prepares the schema, and starts
// Studio, one Runner, the Studio web app unless it is off, and the
// Orchestrator, Studio and the others each as its own database user; on a
// stop request or when one of them ends, it stops the rest.
import { firstAccountMember } from "../domain/init.ts";
import type { ServiceCommand } from "../domain/installation-settings";
import {
  codeApiUrl,
  codeAuthentication,
  containerName,
  databasePasswords,
  databaseUrl,
  nextState,
  postgresImage,
  postgresPasswordFile,
  runnerCode,
  runnerConfig,
  sessionImage,
} from "../domain/state.ts";
import type { Docker, Files, Processes, Randomness } from "../ports.ts";
import { program } from "./runtime.ts";

export type UpPorts = Readonly<{
  docker: Docker;
  processes: Processes;
  files: Files;
  randomness: Randomness;
  report: (line: string) => void;
  startManaged?: (
    services: readonly ServiceCommand[],
    state: ReturnType<typeof nextState>,
  ) => Promise<boolean>;
}>;

export type UpInput = Readonly<{
  /** The repository's root, where Studio, the Runner and the schema's script are. */
  repository: string;
  bundled: boolean;
  workspace: string;
  credentials: string;
  data: string;
  port: number;
  databasePort: number;
  /** Where the Studio web app listens. */
  webPort: number;
  webHost: string;
  /** False with `--no-studio-web`: no web app process and no port for it. */
  studioWeb?: boolean;
  previewHost?: string;
  /** The operating system user, whose team member gets the first account. */
  systemUser: string;
  /** How the person runs the CLI's account commands, for the hint on failure. */
  userAdd: string;
  /** Resolves when SIGINT or SIGTERM arrives. */
  stopRequested: Promise<void>;
}>;

const join = (...parts: readonly string[]) =>
  parts.join("/").replace(/\/+/g, "/");

/** Exit code: 0 stopped on request, 1 something ended on its own or failed, 2 nothing started. */
export async function up(ports: UpPorts, input: UpInput): Promise<0 | 1 | 2> {
  const { docker, processes, files, report } = ports;
  const problems = [
    ...((await files.kind(input.workspace)) === "folder"
      ? []
      : [`--workspace ${input.workspace} is not a folder`]),
    ...((await files.kind(join(input.workspace, ".opencode/.gitignore"))) ===
    "file"
      ? []
      : ["the workspace has no .opencode/.gitignore; the Runner needs it"]),
    ...((await files.kind(join(input.workspace, "catalog.yaml"))) === "file"
      ? []
      : ["the workspace has no catalog.yaml"]),
    ...((await files.kind(input.credentials)) === "folder"
      ? []
      : [`--credentials ${input.credentials} is not a folder`]),
  ];
  if (problems.length > 0) return refuse(report, problems);
  const auth = codeAuthentication(
    await files.readText(join(input.workspace, ".env")),
  );
  if (auth.kind === "invalid")
    return refuse(report, [
      "the code host credentials are incomplete or ambiguous",
    ]);
  if (auth.kind === "app") {
    const key = auth.app.privateKeyFile;
    if ((await files.kind(key)) !== "file")
      return refuse(report, ["the GitHub App private key is not a file"]);
    if (
      (await files.inside(key, input.workspace)) ||
      (await files.inside(key, input.credentials)) ||
      (await files.inside(key, input.repository))
    )
      return refuse(report, [
        "the GitHub App private key is inside a forbidden folder",
      ]);
  }
  if (!(await docker.answers()))
    return refuse(report, ["Docker does not answer; start it first"]);
  if (!(await docker.imagePresent(sessionImage)))
    return refuse(report, [
      `the Runner's session image is missing; run ${input.bundled ? `docker pull ${sessionImage}` : "bun run runner:image"}`,
    ]);
  await files.makeFolder(input.data);
  if (
    (await files.inside(input.data, input.workspace)) ||
    (await files.inside(input.data, input.credentials))
  )
    return refuse(report, [
      "--data must be outside the workspace and credentials folders",
    ]);
  const state = nextState(await files.readState(input.data), {
    workspace: input.workspace,
    credentials: input.credentials,
    port: input.port,
    databasePort: input.databasePort,
    id: ports.randomness.id(),
    passwords: {
      superuser: ports.randomness.secret(),
      studio: ports.randomness.secret(),
      components: ports.randomness.secret(),
      dashboard: ports.randomness.secret(),
    },
  });
  const name = containerName(state);
  const busy = [
    ...((await docker.containerExists(name))
      ? [
          `the container ${name} already exists; another quatilo up may be running on ${input.data}`,
        ]
      : []),
    ...((await processes.portFree(input.port))
      ? []
      : [`port ${input.port} is in use`]),
    ...((await processes.portFree(input.databasePort))
      ? []
      : [`port ${input.databasePort} is in use`]),
    ...(input.studioWeb === false ||
    (await processes.portFree(input.webPort, input.webHost))
      ? []
      : [`port ${input.webPort} is in use on ${input.webHost}`]),
  ];
  if (busy.length > 0) return refuse(report, busy);
  await files.writeState(input.data, state);
  const passwordFile = join(input.data, postgresPasswordFile);
  await files.writeSecret(passwordFile, state.passwords.superuser);

  report(`Starting PostgreSQL (${name}) on 127.0.0.1:${input.databasePort}`);
  if (
    !(await docker.startPostgres({
      name,
      image: postgresImage,
      port: input.databasePort,
      passwordFile,
      ...(ports.startManaged ? { persistent: true } : {}),
    }))
  ) {
    report("PostgreSQL did not start");
    await docker.remove(name);
    return 1;
  }
  const fail = async (message: string) => {
    report(message);
    await docker.remove(name);
    return 1 as const;
  };
  if (!(await docker.waitReady(name, 60_000)))
    return fail("PostgreSQL did not become ready within a minute");
  const schema = await processes.run(
    [
      ...program(input.repository, "db-prepare", input.bundled),
      "--coordinated",
    ],
    {
      DATABASE_URL: databaseUrl(state, "superuser"),
      ...databasePasswords(state),
    },
    "none",
  );
  if (schema !== 0) return fail("the schema could not be prepared");
  await firstAccount(ports, input, state);

  // Whatever happens from here, what started is stopped (code review, round 1).
  const children: ReturnType<Processes["start"]>[] = [];
  try {
    const runs = join(input.data, "runs");
    await files.makeFolder(runs);
    const config = join(input.data, "runner.json");
    let apiUrl: string | undefined;
    let validCodeHost = true;
    if (auth.kind !== "none") {
      try {
        apiUrl = codeApiUrl(
          await files.readYaml(join(input.workspace, "orchestrator.yaml")),
        );
      } catch {
        validCodeHost = false;
        report(
          "the Orchestrator configuration is invalid; code sessions are disabled",
        );
      }
    }
    const tokenFile = join(input.data, "code-token");
    const code =
      auth.kind === "none" || !validCodeHost
        ? undefined
        : runnerCode(
            auth,
            { tokenFile, cacheFolder: join(input.data, "code-cache") },
            apiUrl,
          );
    if (code !== undefined) {
      await files.makeFolder(code.cacheFolder);
      if (auth.kind === "token") await files.writeSecret(tokenFile, auth.token);
    }
    await files.writeJson(
      config,
      runnerConfig(state, runs, code, input.previewHost),
    );
    const workspace = ["--workspace", input.workspace];
    const components = { DATABASE_URL: databaseUrl(state, "components") };
    const services = [
      {
        program: "studio",
        args: [...workspace, "--port", String(input.port)],
        env: { DATABASE_URL: databaseUrl(state, "studio") },
      },
      {
        program: "runner",
        args: ["--config", config, ...workspace],
        env: components,
      },
      ...(input.studioWeb === false
        ? []
        : [
            {
              program: "studio-web" as const,
              args: [
                "--studio",
                `http://127.0.0.1:${input.port}`,
                "--host",
                input.webHost,
                "--port",
                String(input.webPort),
                ...workspace,
              ],
              env: {},
            },
          ]),
      { program: "orchestrator", args: workspace, env: components },
    ] as const satisfies readonly ServiceCommand[];
    if (ports.startManaged) {
      const healthy = await ports.startManaged(services, state);
      if (!healthy)
        report("Managed installation could not be started or verified");
      return healthy ? 0 : 1;
    }
    const names = {
      studio: "Studio",
      runner: "the Runner",
      "studio-web": "the Studio web app",
      orchestrator: "the Orchestrator",
    } as const;
    const started = services.map((service) => {
      const child = processes.start(
        [
          ...program(input.repository, service.program, input.bundled),
          "serve",
          ...service.args,
        ],
        service.env,
      );
      children.push(child);
      return { name: names[service.program], child };
    });
    report(`Studio: http://127.0.0.1:${input.port} (Ctrl-C stops Quatilo)`);
    report(
      input.studioWeb === false
        ? "Studio web app: off"
        : `Studio web app: http://${shownHost(input.webHost)}:${input.webPort}`,
    );
    const ended = await Promise.race([
      input.stopRequested.then(() => "requested" as const),
      ...started.map(({ name, child }) => child.exited.then(() => name)),
    ]);
    if (ended !== "requested")
      report(`${ended} stopped on its own; stopping the rest`);
    return ended === "requested" ? 0 : 1;
  } finally {
    if (!ports.startManaged) {
      await Promise.all(children.map((c) => c.stop()));
      await docker.remove(name);
      report("Quatilo stopped; the data stays for the next quatilo up");
    }
  }
}

/**
 * Creates the first account when Studio has none, through Studio's own
 * `user-add --first`, and shows its generated password at once, before
 * anything else can fail; the password goes to no file (specs/094-cli-init).
 */
async function firstAccount(
  ports: UpPorts,
  input: UpInput,
  state: ReturnType<typeof nextState>,
): Promise<void> {
  const { files, report } = ports;
  const teams = join(input.workspace, "teams");
  let parsed: readonly unknown[];
  try {
    const names = ((await files.entries(teams)) ?? [])
      .filter((entry) => entry.kind === "file" && !entry.path.includes("/"))
      .map((entry) => entry.path)
      .filter((name) => /\.ya?ml$/.test(name))
      .toSorted();
    parsed = await Promise.all(
      names.map((name) => files.readYaml(join(teams, name))),
    );
  } catch {
    report(
      `No account was created: the workspace's teams cannot be read. Fix them, then run ${input.userAdd} <username>`,
    );
    return;
  }
  const username = firstAccountMember(parsed, input.systemUser);
  if (username === null) {
    report(
      `No account was created: the workspace's teams list no member. List one, then run ${input.userAdd} <username>`,
    );
    return;
  }
  const password = ports.randomness.secret();
  const code = await ports.processes.run(
    [
      ...program(input.repository, "studio", input.bundled),
      "user-add",
      username,
      "--workspace",
      input.workspace,
      "--first",
    ],
    { DATABASE_URL: databaseUrl(state, "studio") },
    { text: `${password}\n` },
  );
  if (code === 0) {
    report(`Sign in as ${username} with the password ${password}`);
    report(
      "This password is shown only now and kept nowhere; change it with quatilo user password",
    );
  } else if (code !== 3)
    report(
      `Studio refused a first account for ${username}, as it says above; if no account exists yet, create one with ${input.userAdd} <username>`,
    );
}

/** A wildcard address cannot be opened; the machine's loopback can. */
const shownHost = (host: string) =>
  host === "0.0.0.0" || host === "::"
    ? "127.0.0.1"
    : host.includes(":")
      ? `[${host}]`
      : host;

function refuse(
  report: (line: string) => void,
  problems: readonly string[],
): 2 {
  for (const p of problems) report(p);
  return 2;
}

// `quatilo doctor` (specs/093-cli-doctor): checks the machine and, when it has
// them, an installation, a workspace and its credentials, printing one line
// per check. It changes nothing, except that `pull` downloads the pinned
// session image.
import { defaults } from "../domain/command.ts";
import {
  type Check,
  credentialCheck,
  credentialFiles,
  credentialsFolderCheck,
  diskCheck,
  dockerAtLoginCheck,
  dockerCheck,
  exitCode,
  type InstallationView,
  imageCheck,
  installationCheck,
  line,
  lingerCheck,
  portCheck,
  portSharingChecks,
  summary,
  unknownCredentials,
  validatorCheck,
  validatorsAbsent,
  workspaceFilesCheck,
} from "../domain/doctor.ts";
import type { Docker, Files, Machine, Processes } from "../ports.ts";
import { program } from "./runtime.ts";
import { prepareSessionImage } from "./session-image.ts";

export type DoctorPorts = Readonly<{
  docker: Docker;
  processes: Processes;
  files: Files;
  machine: Machine;
  /** What the data folder holds. */
  installation: (data: string) => Promise<InstallationView>;
  print: (line: string) => void;
}>;

export type DoctorInput = Readonly<{
  platform: "darwin" | "linux" | "other";
  user: string;
  data: string;
  workspace: string | null;
  credentials: string | null;
  port: number | null;
  databasePort: number | null;
  webPort: number | null;
  webHost: string | null;
  pull: boolean;
  image: string;
  /** Where the running CLI's programs are. */
  repository: string;
  bundled: boolean;
}>;

const join = (...parts: readonly string[]) =>
  parts.join("/").replace(/\/+/g, "/");

const validators = [
  { name: "studio", component: "Studio" },
  { name: "orchestrator", component: "the Orchestrator" },
  { name: "studio-web", component: "the Studio web app" },
] as const;

/** Exit code: 0 when no check is a problem, 1 otherwise. */
export async function doctor(
  ports: DoctorPorts,
  input: DoctorInput,
): Promise<0 | 1> {
  const { docker, processes, files, machine } = ports;
  const checks: Check[] = [];
  const add = (check: Check | null) => {
    if (!check) return;
    checks.push(check);
    ports.print(line(check));
  };

  const view = await ports.installation(input.data);
  add(installationCheck(input.data, view));
  const installed = view.kind === "installation" ? view : null;

  const version = await docker.version();
  add(dockerCheck(version));
  add(
    imageCheck(
      input.image,
      version.kind !== "answers"
        ? "docker-silent"
        : input.pull
          ? await prepareSessionImage(
              { docker, report: ports.print },
              input.image,
            )
          : (await docker.imagePresent(input.image))
            ? "present"
            : "missing",
    ),
  );

  add(diskCheck(input.data, await machine.freeBytes(input.data)));

  // An installation is checked by the services its settings record; without
  // one, by what `up` and `install` start.
  const runs = (program: string) =>
    installed === null || installed.services.includes(program);
  const studioPort = input.port ?? installed?.ports.studio ?? defaults.port;
  // An installation does not record its web app's bind address, so without
  // --web-host its port is tested on every IPv4 address.
  const webHost = input.webHost ?? (installed ? "0.0.0.0" : defaults.webHost);
  const checkedPorts = [
    ...(runs("studio") || input.port !== null
      ? [
          {
            name: "Studio",
            flag: "--port",
            port: studioPort,
            host: "127.0.0.1",
            recorded: installed?.ports.studio ?? null,
          },
        ]
      : []),
    ...(runs("studio-web") || input.webPort !== null
      ? [
          {
            name: "Studio web app",
            flag: "--web-port",
            port: input.webPort ?? installed?.ports.web ?? defaults.webPort,
            host: webHost,
            recorded: installed?.ports.web ?? null,
          },
        ]
      : []),
    {
      name: "PostgreSQL",
      flag: "--database-port",
      port:
        input.databasePort ??
        installed?.ports.database ??
        defaults.databasePort,
      host: "127.0.0.1",
      recorded: installed?.ports.database ?? null,
    },
  ];
  for (const check of portSharingChecks(checkedPorts)) add(check);
  for (const { recorded, ...entry } of checkedPorts)
    add(
      portCheck({
        ...entry,
        free: await processes.portFree(entry.port, entry.host),
        owner: recorded === entry.port ? input.data : null,
      }),
    );

  if (input.platform === "linux")
    add(lingerCheck(input.user, await machine.linger(input.user)));
  if (input.platform === "darwin")
    add(dockerAtLoginCheck(await machine.dockerAtLogin()));

  const workspace = input.workspace ?? installed?.workspace ?? null;
  const credentials = input.credentials ?? installed?.credentials ?? null;
  if (workspace !== null) {
    const folder = (await files.kind(workspace)) === "folder";
    add(
      workspaceFilesCheck(workspace, {
        folder,
        gitignore:
          folder &&
          (await files.kind(join(workspace, ".opencode/.gitignore"))) ===
            "file",
        catalog:
          folder &&
          (await files.kind(join(workspace, "catalog.yaml"))) === "file",
      }),
    );
    if (folder) {
      const root = installed ? join(input.data, "current") : input.repository;
      const bundled = installed ? true : input.bundled;
      const commands = validators
        .filter(({ name }) => runs(name))
        .map((entry) => ({
          ...entry,
          command: program(root, entry.name, bundled),
        }));
      const present = await Promise.all(
        commands.map(
          async ({ command }) =>
            (await files.kind(command[command.length - 1] as string)) ===
            "file",
        ),
      );
      if (present.every(Boolean))
        for (const entry of commands)
          add(
            validatorCheck(
              entry.component,
              await processes.capture(
                [
                  ...entry.command,
                  "validate",
                  "--workspace",
                  workspace,
                  ...(entry.name === "studio-web"
                    ? ["--studio", `http://127.0.0.1:${studioPort}`]
                    : []),
                ],
                {},
              ),
            ),
          );
      else add(validatorsAbsent(input.data));
    }
  }
  if (credentials !== null) {
    const entries = await files.entries(credentials);
    add(credentialsFolderCheck(credentials, entries));
    if (workspace !== null && entries !== null) {
      let needed: ReturnType<typeof credentialFiles>;
      try {
        needed = credentialFiles(
          await files.readYaml(join(workspace, "models.yaml")),
          await files.readYaml(join(workspace, "opencode.json")),
        );
      } catch {
        needed = {
          problems: ["models.yaml or opencode.json cannot be parsed"],
        };
      }
      if ("problems" in needed) add(unknownCredentials(needed.problems));
      else
        for (const entry of needed) {
          let state: "present" | "empty" | "missing" | "unreadable" = "missing";
          try {
            const text =
              entry.file === null
                ? null
                : await files.readText(join(credentials, entry.file));
            state =
              text === null
                ? "missing"
                : text.trim() === ""
                  ? "empty"
                  : "present";
          } catch {
            state = "unreadable";
          }
          add(credentialCheck(credentials, entry, state));
        }
    }
  }

  ports.print(summary(checks));
  return exitCode(checks);
}

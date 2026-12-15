import { rm } from "node:fs/promises";
import { join } from "node:path";
import { files } from "../../src/adapters/files";
import { readInstallationSettings } from "../../src/adapters/installation-settings.ts";
import { runSupervisorCommand } from "../../src/adapters/supervisor";
import { rotationLabel } from "../../src/domain/lifecycle.ts";
import { containerName } from "../../src/domain/state";

export const platform =
  process.platform === "darwin" && process.arch === "arm64"
    ? "darwin-arm64"
    : process.platform === "linux" && process.arch === "x64"
      ? "linux-x64"
      : null;

/**
 * Where disposable installations live: `/tmp` unless QUATILO_TEST_BIND_ROOT
 * names a folder Docker can bind mount from, for a Docker VM that does not
 * share `/tmp`, such as a Colima limited to some folders.
 */
export const disposableParent = () =>
  process.env.QUATILO_TEST_BIND_ROOT || "/tmp";

export async function run(argv: string[], cwd: string, stdin?: string) {
  const child = Bun.spawn(argv, {
    cwd,
    env: {
      PATH: `${cwd}/bin:${process.env.PATH ?? ""}`,
      HOME: process.env.HOME,
      XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME,
      XDG_RUNTIME_DIR: process.env.XDG_RUNTIME_DIR,
      DBUS_SESSION_BUS_ADDRESS: process.env.DBUS_SESSION_BUS_ADDRESS,
      GH_TOKEN: "",
    },
    stdin: stdin === undefined ? "ignore" : "pipe",
    stdout: "pipe",
    stderr: "pipe",
  });
  if (stdin !== undefined && child.stdin) {
    child.stdin.write(stdin);
    await child.stdin.end();
  }
  const [code, stdout, stderr] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
  ]);
  if (code !== 0)
    throw new Error(`${argv[0]} exited ${code}: ${stdout}\n${stderr}`);
  return stdout + stderr;
}

export function reservePorts(count = 3) {
  return Array.from({ length: count }, () =>
    Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response() }),
  );
}

export async function signIn(
  port: string,
  username = "ana",
  password = "synthetic-password",
) {
  const response = await fetch(`http://127.0.0.1:${port}/sessions`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ username, password }),
    signal: AbortSignal.timeout(5_000),
  });
  await response.body?.cancel();
  if (response.status !== 201)
    throw new Error(
      `the disposable Studio sign-in returned ${response.status}`,
    );
}

export async function removeInstallation(root: string, data: string) {
  const state = await files.readState(data);
  try {
    if (!state) return;
    if (!/^[0-9a-f]{12}$/.test(state.id))
      throw new Error("cannot clean an installation with an invalid ID");
    const systemd = platform === "linux-x64";
    const directory = systemd
      ? join(
          process.env.XDG_CONFIG_HOME ||
            join(process.env.HOME ?? "", ".config"),
          "systemd/user",
        )
      : join(process.env.HOME ?? "", "Library/LaunchAgents");
    const settings = await readInstallationSettings(data);
    const units =
      settings?.services.map(({ unit }) => unit) ??
      ["runner", "studio", "studio-web", "orchestrator", "dashboard"].map(
        (program) =>
          `quatilo-${state.id}-${program}${systemd ? ".service" : ""}`,
      );
    for (const unit of systemd ? units : [...units, rotationLabel(state.id)]) {
      await runSupervisorCommand(
        systemd
          ? ["systemctl", "--user", "disable", "--now", unit]
          : ["launchctl", "bootout", `gui/${process.getuid?.()}/${unit}`],
      );
      await rm(join(directory, systemd ? unit : `${unit}.plist`), {
        force: true,
      });
    }
    if (systemd)
      await runSupervisorCommand(["systemctl", "--user", "daemon-reload"]);
    const container = containerName(state);
    await runSupervisorCommand(["docker", "rm", "-f", container]);
    await runSupervisorCommand(["docker", "volume", "rm", container]);
    await rm(join("/tmp", `quatilo-runner-${container}.lock`), { force: true });
  } finally {
    await rm(root, { recursive: true, force: true });
  }
}

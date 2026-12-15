import { constants } from "node:fs";
import { link, mkdtemp, open, rename, rmdir, unlink } from "node:fs/promises";
import { basename, dirname, join } from "node:path";
import {
  containerName,
  databasePasswords,
  databaseUrl,
  type State,
} from "../domain/state";
import type { Installation, Processes } from "../ports";
import { files } from "./files";
import { readInstallationSettings } from "./installation-settings";
import { privateRoot, syncDirectory } from "./private-root";
import { randomness } from "./randomness";
import { runSupervisorCommand } from "./supervisor";

async function installedDashboard(data: string) {
  const root = await privateRoot(data);
  if (!root) return null;
  const settings = await readInstallationSettings(root);
  if (!settings?.services.some(({ program }) => program === "dashboard"))
    return null;
  const state = await files.readState(root);
  if (
    !state ||
    state.workspace !== settings.workspace ||
    state.credentials !== settings.credentials
  )
    throw new Error("installation state does not match its dashboard service");
  return { root, state };
}

const dashboardPasswordFile = "dashboard-password";

async function readDashboardPassword(root: string): Promise<string | null> {
  const file = await open(
    join(root, dashboardPasswordFile),
    constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
  ).catch((error: unknown) => {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  });
  if (!file) return null;
  try {
    const info = await file.stat();
    if (
      !info.isFile() ||
      info.uid !== process.getuid?.() ||
      (info.mode & 0o077) !== 0 ||
      info.size !== 32
    )
      throw new Error("invalid private dashboard password file");
    const data = Buffer.alloc(33);
    const { bytesRead } = await file.read(data, 0, data.length, 0);
    const password = data.toString("utf8", 0, bytesRead);
    if (!/^[a-f0-9]{32}$/.test(password))
      throw new Error("invalid private dashboard password");
    return password;
  } finally {
    await file.close();
  }
}

export async function dashboardPasswordForUpgrade(
  bundle: string,
  url: string,
): Promise<string | undefined> {
  const versions = dirname(bundle);
  if (basename(versions) !== "versions") return undefined;
  const installation = await installedDashboard(dirname(versions));
  if (!installation || url !== databaseUrl(installation.state, "superuser"))
    return undefined;
  const { root, state } = installation;
  const previous =
    state.passwords.dashboard ?? (await readDashboardPassword(root));
  if (previous !== null) return previous;

  // Keep legacy state.json readable by the preceding binary during recovery.
  const staging = await mkdtemp(join(root, ".dashboard-password-"));
  const temporary = join(staging, dashboardPasswordFile);
  try {
    const password = randomness.secret();
    const file = await open(temporary, "wx", 0o600);
    try {
      await file.writeFile(password);
      await file.sync();
    } finally {
      await file.close();
    }
    try {
      await link(temporary, join(root, dashboardPasswordFile));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    }
    await syncDirectory(root);
    const saved = await readDashboardPassword(root);
    if (!saved) throw new Error("dashboard password was not saved");
    return saved;
  } finally {
    await unlink(temporary).catch(() => {});
    await rmdir(staging);
  }
}

export async function installedDashboardUrl(
  data: string,
  url: string | undefined,
): Promise<string | undefined> {
  if (!url?.startsWith("postgresql://quatilo_components:")) return url;
  const installation = await installedDashboard(data);
  if (!installation || url !== databaseUrl(installation.state, "components"))
    throw new Error("dashboard database URL does not match its installation");
  const password =
    installation.state.passwords.dashboard ??
    (await readDashboardPassword(installation.root));
  if (!password)
    throw new Error("the installed dashboard has no database password");
  return databaseUrl(
    {
      ...installation.state,
      passwords: { ...installation.state.passwords, dashboard: password },
    },
    "dashboard",
  );
}

export function installationDatabase(
  root: string,
  state: State,
  processes: Processes,
  report: (message: string) => void,
): Pick<Installation, "migrate" | "databaseMatches"> {
  const name = containerName(state);
  const environment = {
    DATABASE_URL: databaseUrl(state, "superuser"),
    ...databasePasswords(state),
  };
  const identify = async () => {
    const result = await runSupervisorCommand([
      "docker",
      "inspect",
      "--format",
      '{{.Id}} {{.State.Running}} {{range (index .NetworkSettings.Ports "5432/tcp")}}{{.HostIp}}:{{.HostPort}} {{end}}{{range .Mounts}}{{if eq .Destination "/var/lib/postgresql/data"}}{{.Name}}{{end}}{{end}}',
      name,
    ]);
    const [id, ...details] = result.output.trim().split(" ");
    return result.code === 0 &&
      /^[0-9a-f]{64}$/.test(id) &&
      details.join(" ") === `true 127.0.0.1:${state.databasePort} ${name}`
      ? id
      : null;
  };
  return {
    async migrate(candidate) {
      const id = await identify();
      if (!id) return "backup-failed";
      const backup = await mkdtemp(join(root, "backup-"));
      const temporary = join(backup, "database.partial");
      const output = join(backup, "database.dump");
      try {
        const file = await open(temporary, "wx", 0o600);
        try {
          const dump = Bun.spawn(
            [
              "docker",
              "exec",
              id,
              "pg_dump",
              "-U",
              "quatilo",
              "-Fc",
              "quatilo",
            ],
            { stdin: "ignore", stdout: file.fd, stderr: "inherit" },
          );
          if ((await dump.exited) !== 0 || (await file.stat()).size === 0)
            return "backup-failed";
          await file.sync();
        } finally {
          await file.close();
        }
        await rename(temporary, output);
        await syncDirectory(backup);
        await syncDirectory(root);
        report(`database backup: ${output}`);
      } catch {
        return "backup-failed";
      } finally {
        await unlink(temporary).catch(() => {});
      }
      if ((await identify()) !== id) return "migration-failed";
      return (await processes.run(
        [join(candidate, "db-prepare"), "--coordinated", "--existing"],
        environment,
        "none",
      )) === 0
        ? "ready"
        : "migration-failed";
    },
    async databaseMatches(version) {
      return (
        Boolean(await identify()) &&
        (await processes.run(
          [join(version, "db-prepare"), "--existing"],
          environment,
          "none",
        )) === 0
      );
    },
  };
}

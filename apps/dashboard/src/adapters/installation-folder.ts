// An installation's data folder on this machine, read only. Files are read
// with a size limit and without following a symbolic link where the CLI
// writes one; `current` is resolved only inside `versions/`. `state.json`,
// the dashboard's password file and anything else not listed here are never
// opened. Health is probed by GET on loopback addresses only.
import { constants } from "node:fs";
import { lstat, open, readdir, realpath, stat } from "node:fs/promises";
import { basename, join, relative } from "node:path";
import {
  type FolderFiles,
  healthCheckOf,
  healthTargetsOf,
  type HealthCheck,
  type HealthTarget,
  installationOf,
  isLoopbackHttp,
  isPackageName,
  settingsOf,
} from "../domain/installation.ts";
import { failed, ok } from "../domain/rows.ts";
import type { InstallationFolder } from "../ports.ts";

const limit = 1024 * 1024;

/** A file's text, or null when it is missing, a link, too large or unreadable. */
async function readSmall(path: string): Promise<string | null> {
  try {
    const file = await open(
      path,
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const info = await file.stat();
      if (!info.isFile() || info.size > limit) return null;
      return await file.readFile("utf8");
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

const changedAt = async (path: string) => {
  try {
    return (await stat(path)).mtime.toISOString();
  } catch {
    return null;
  }
};

const entries = async (path: string) => {
  try {
    return await readdir(path, { withFileTypes: true });
  } catch {
    return [];
  }
};

export type Probe = (target: HealthTarget) => Promise<HealthCheck>;

/** GET with no redirect and a short timeout, refusing anything not on loopback. */
export const probeHttp: Probe = async (target) => {
  if (!isLoopbackHttp(target.address))
    return healthCheckOf(target, null, "not a loopback address");
  try {
    const response = await fetch(target.address, {
      redirect: "manual",
      signal: AbortSignal.timeout(3000),
    });
    await response.body?.cancel();
    return healthCheckOf(target, response.status, null);
  } catch (error) {
    return healthCheckOf(
      target,
      null,
      typeof error === "object" && error !== null && "message" in error
        ? String(error.message)
        : "no answer",
    );
  }
};

/** The files of `folder` the view needs, gathered as `FolderFiles`. */
export async function gatherFolder(folder: string): Promise<FolderFiles> {
  const installation = await readSmall(join(folder, "installation.json"));
  const versionsDir = join(folder, "versions");
  const versions = await Promise.all(
    (await entries(versionsDir))
      .filter((entry) => entry.isDirectory() && !entry.name.startsWith("."))
      .map(async (entry) => ({
        name: entry.name,
        release: await readSmall(
          join(versionsDir, entry.name, ".quatilo/release.json"),
        ),
      })),
  );
  let current: string | null = null;
  try {
    if ((await lstat(join(folder, "current"))).isSymbolicLink()) {
      const target = await realpath(join(folder, "current"));
      const inside = relative(await realpath(versionsDir), target);
      if (inside !== "" && !inside.startsWith("..") && !inside.includes("/"))
        current = basename(target);
    }
  } catch {}
  const journalPath = join(folder, "upgrade-journal.json");
  const journalText = await readSmall(journalPath);
  const journalTime = await changedAt(journalPath);
  const historyDir = join(folder, "upgrade-history");
  const history = (
    await Promise.all(
      (
        await entries(historyDir)
      )
        .filter((entry) => entry.isDirectory())
        .map(async (entry) => {
          const path = join(historyDir, entry.name, "journal.json");
          const text = await readSmall(path);
          const time = await changedAt(path);
          return text === null || time === null
            ? null
            : { text, changedAt: time };
        }),
    )
  ).filter((entry) => entry !== null);
  const backups = (
    await Promise.all(
      (
        await entries(folder)
      )
        .filter(
          (entry) => entry.isDirectory() && entry.name.startsWith("backup-"),
        )
        .map(async (entry) => {
          try {
            const info = await stat(join(folder, entry.name, "database.dump"));
            return info.isFile()
              ? {
                  name: entry.name,
                  bytes: info.size,
                  createdAt: info.mtime.toISOString(),
                }
              : null;
          } catch {
            return null;
          }
        }),
    )
  ).filter((entry) => entry !== null);
  const workspace = settingsOf(installation)?.workspace ?? null;
  let plugins: unknown = null;
  let pluginsProblem: string | null = null;
  const packages: Record<string, unknown> = {};
  if (workspace !== null) {
    const registry = await readSmall(join(workspace, "plugins/plugins.yaml"));
    if (registry !== null) {
      try {
        plugins = Bun.YAML.parse(registry);
      } catch {
        pluginsProblem = "plugins/plugins.yaml is not valid YAML";
      }
      const declared = (plugins as { plugins?: unknown } | null)?.plugins;
      for (const entry of Array.isArray(declared) ? declared : []) {
        const name = (entry as { package?: unknown } | null)?.package;
        if (typeof name !== "string" || !isPackageName(name)) continue;
        const manifest = await readSmall(
          join(workspace, "node_modules", name, "package.json"),
        );
        if (manifest === null) continue;
        try {
          packages[name] = JSON.parse(manifest);
        } catch {}
      }
    }
  }
  return {
    folder,
    installation,
    current,
    versions,
    journal:
      journalText === null || journalTime === null
        ? null
        : { text: journalText, changedAt: journalTime },
    history,
    backups,
    plugins,
    pluginsProblem,
    packages,
  };
}

export function installationFolder(
  folder: string,
  probe: Probe = probeHttp,
): InstallationFolder {
  return {
    read: async () => {
      try {
        const info = installationOf(await gatherFolder(folder));
        const health = await Promise.all(
          healthTargetsOf(info.settings).map(probe),
        );
        return ok({ ...info, health });
      } catch (error) {
        return failed({
          kind: "error",
          code: null,
          message:
            typeof error === "object" && error !== null && "message" in error
              ? String(error.message)
              : "the installation folder could not be read",
        });
      }
    },
  };
}

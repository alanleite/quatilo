// Facts about the machine that `quatilo doctor` reads: free disk space,
// systemd linger and what starts Docker at login on macOS. The locations are
// options so a test reads them from a disposable folder.
import { lstat, readFile, statfs } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import type { Machine } from "../ports.ts";

const exists = (path: string) =>
  lstat(path).then(
    () => true,
    (error: NodeJS.ErrnoException) =>
      error.code === "ENOENT" ? false : Promise.reject(error),
  );

export function createMachine(
  options: Readonly<{
    /** Present only when systemd runs the machine. */
    systemdRuntime?: string;
    /** One file per user whose manager lingers. */
    lingerFolder?: string;
    home?: string;
  }> = {},
): Machine {
  const systemdRuntime = options.systemdRuntime ?? "/run/systemd/system";
  const lingerFolder = options.lingerFolder ?? "/var/lib/systemd/linger";
  const home = options.home ?? homedir();
  return {
    async freeBytes(path) {
      let current = resolve(path);
      for (;;) {
        try {
          const disk = await statfs(current);
          return Number(disk.bavail) * Number(disk.bsize);
        } catch (error) {
          const code = (error as NodeJS.ErrnoException).code;
          const parent = dirname(current);
          if ((code !== "ENOENT" && code !== "ENOTDIR") || parent === current)
            return null;
          current = parent;
        }
      }
    },
    async linger(user) {
      try {
        if (!(await exists(systemdRuntime))) return null;
        return await exists(join(lingerFolder, user));
      } catch {
        return null;
      }
    },
    async dockerAtLogin() {
      const group = join(home, "Library/Group Containers/group.com.docker");
      const desktop = await Promise.all(
        [
          ["settings-store.json", "AutoStart"],
          ["settings.json", "autoStart"],
        ].map(async ([file, key]) => {
          try {
            const parsed = JSON.parse(
              await readFile(join(group, file as string), "utf8"),
            );
            return parsed?.[key as string] === true;
          } catch {
            return false;
          }
        }),
      );
      const colima = await exists(
        join(home, "Library/LaunchAgents/homebrew.mxcl.colima.plist"),
      ).catch(() => false);
      return [
        ...(desktop.some(Boolean) ? (["docker-desktop"] as const) : []),
        ...(colima ? (["colima"] as const) : []),
      ];
    },
  };
}

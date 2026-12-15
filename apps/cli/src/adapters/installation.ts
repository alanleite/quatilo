import {
  lstat,
  mkdtemp,
  realpath,
  rename,
  rmdir,
  stat,
  symlink,
  unlink,
} from "node:fs/promises";
import { isAbsolute, join, relative } from "node:path";
import {
  type InstalledVersion,
  parseInstalledIdentity,
} from "../domain/release";
import type { Installation } from "../ports";
import { privateRoot, syncDirectory } from "./private-root";

export function createInstallation(
  input: Readonly<{
    root: string;
    versions: string;
    identify: (path: string) => Promise<InstalledVersion | null>;
    validate: Installation["validate"];
    stopRunner: Installation["stopRunner"];
    stopServices: Installation["stopServices"];
    migrate: Installation["migrate"];
    databaseMatches: Installation["databaseMatches"];
    start: Installation["start"];
    healthy: Installation["healthy"];
  }>,
): Installation {
  let runnerStopped = false;
  let servicesStopped = false;
  const allowed = async (path: string): Promise<string | null> => {
    const root = await privateRoot(input.root);
    const versions = await privateRoot(input.versions);
    if (!root || !versions || !isAbsolute(path)) return null;
    const target = await realpath(path);
    if (!(await stat(target)).isDirectory()) return null;
    const within = relative(versions, target);
    return within !== "" &&
      within !== ".." &&
      !within.startsWith("../") &&
      !isAbsolute(within)
      ? target
      : null;
  };
  return {
    async current() {
      try {
        const root = await privateRoot(input.root);
        if (!root) return null;
        const current = join(root, "current");
        if (!(await lstat(current)).isSymbolicLink()) return null;
        const path = await allowed(await realpath(current));
        if (!path) return null;
        const identity = parseInstalledIdentity(await input.identify(path));
        return identity?.path === path ? identity : null;
      } catch {
        return null;
      }
    },
    validate: input.validate,
    async stopRunner(options) {
      const result = await input.stopRunner(options);
      runnerStopped = result === "stopped";
      return result;
    },
    async stopServices() {
      if (!runnerStopped) return false;
      servicesStopped = await input.stopServices();
      return servicesStopped;
    },
    async migrate(candidate) {
      if (!servicesStopped || !(await input.identify(candidate)))
        return "migration-failed";
      return input.migrate(candidate);
    },
    async databaseMatches(version) {
      return (
        Boolean(await input.identify(version)) && input.databaseMatches(version)
      );
    },
    async select(path) {
      if (!runnerStopped || !servicesStopped || !isAbsolute(path)) return false;
      let temporary: string | null = null;
      try {
        const root = await privateRoot(input.root);
        if (!root) return false;
        const target = await allowed(path);
        if (!target || !(await input.identify(target))) return false;
        const current = join(root, "current");
        if (!(await lstat(current)).isSymbolicLink()) return false;
        temporary = await mkdtemp(join(root, ".switch-"));
        await symlink(target, join(temporary, "current"));
        await rename(join(temporary, "current"), current);
        await syncDirectory(root);
        return true;
      } catch {
        return false;
      } finally {
        if (temporary) {
          await unlink(join(temporary, "current")).catch(() => {});
          await rmdir(temporary).catch(() => {});
        }
      }
    },
    async start() {
      if (!servicesStopped) return false;
      runnerStopped = false;
      servicesStopped = false;
      return input.start();
    },
    healthy: input.healthy,
  };
}

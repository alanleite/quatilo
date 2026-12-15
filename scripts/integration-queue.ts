import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import {
  lstatSync,
  mkdirSync,
  readdirSync,
  readlinkSync,
  renameSync,
  rmSync,
  rmdirSync,
  symlinkSync,
  unlinkSync,
} from "node:fs";
import { join } from "node:path";

const lockPath =
  process.platform === "darwin"
    ? "/private/tmp/quatilo-integration.lock"
    : "/tmp/quatilo-integration.lock";

const codeOf = (error: unknown) => (error as { code?: string }).code;
const legacyAge = 30 * 60_000;
const recoveryMarker = ".recovery";

function legacyProcesses(path: string) {
  const columns = ["-o", "pid=,ppid=,args="];
  const flags = process.platform === "linux" ? ["-e", "-ww"] : ["-axww"];
  let ps = spawnSync("ps", [...flags, ...columns], { encoding: "utf8" });
  if (ps.status !== 0 && ps.stderr?.includes("BusyBox"))
    ps = spawnSync("ps", columns, { encoding: "utf8" });
  if (ps.status !== 0) return { nested: false, busy: true };
  const processes = ps.stdout.split("\n").flatMap((line) => {
    const match = /^\s*(\d+)\s+(\d+)\s+(.+)$/.exec(line);
    if (!match) return [];
    return [
      {
        pid: Number(match[1]),
        parent: Number(match[2]),
        command: match[3]?.replaceAll("\\012", " ") ?? "",
      },
    ];
  });
  const byPid = new Map(processes.map((entry) => [entry.pid, entry]));
  const wrappers = processes.filter(
    ({ command }) =>
      /^(?:\S*\/)?(?:sh|bash|dash|zsh)\s.*\bwhile\s+!\s+mkdir\b/.test(
        command,
      ) &&
      /\btrap\b.*\brmdir\b/.test(command) &&
      (command.includes(path) ||
        (path.startsWith("/private/tmp/") && command.includes(path.slice(8)))),
  );
  const wrappersByPid = new Set(wrappers.map(({ pid }) => pid));
  let parent = process.ppid;
  while (parent > 1) {
    if (wrappersByPid.has(parent)) return { nested: true, busy: true };
    parent = byPid.get(parent)?.parent ?? 0;
  }
  const busy =
    wrappers.length > 0 ||
    (path === lockPath &&
      processes.some(({ command }) =>
        /^(?:\S*\/)?bun\s+test\b.*\/integration(?:[/\s]|$)/.test(command),
      ));
  return { nested: false, busy };
}

function retireLock(path: string, claimant: string) {
  // Move the owned directory before removing its marker.
  const retired = `${path}.released-${claimant}`;
  renameSync(path, retired);
  rmSync(retired, { recursive: true });
}

function recoverLegacy(
  path: string,
  owner: string,
  checkAncestry: boolean,
): boolean {
  const directory = lstatSync(path, { throwIfNoEntry: false });
  if (!directory?.isDirectory()) return false;
  const stale = Date.now() - directory.mtimeMs > legacyAge;
  if (!checkAncestry && !stale) return false;
  const { nested, busy } = legacyProcesses(path);
  if (nested) return true;
  if (!stale || busy) return false;

  const current = lstatSync(path, { throwIfNoEntry: false });
  if (current?.ino !== directory.ino || current.mtimeMs !== directory.mtimeMs)
    return false;
  const marker = join(path, recoveryMarker);
  try {
    symlinkSync(owner, marker);
  } catch (error) {
    if (codeOf(error) === "ENOENT" || codeOf(error) === "EEXIST") return false;
    throw error;
  }
  const claimed = lstatSync(path, { throwIfNoEntry: false });
  const entries = claimed?.ino === directory.ino ? readdirSync(path) : [];
  if (entries.length === 1 && entries[0] === recoveryMarker) {
    retireLock(path, owner);
  } else {
    try {
      if (readlinkSync(marker) === owner) unlinkSync(marker);
    } catch (error) {
      if (codeOf(error) !== "ENOENT" && codeOf(error) !== "EINVAL") throw error;
    }
  }
  return false;
}

function recoverOrphan(
  path: string,
  claimant: string,
  checkAncestry: boolean,
): boolean {
  let entries: string[];
  try {
    entries = readdirSync(path);
  } catch (error) {
    if (codeOf(error) === "ENOENT") return false;
    throw error;
  }
  if (entries.length === 0) return recoverLegacy(path, claimant, checkAncestry);
  const owner = entries[0];
  if (entries.length !== 1 || owner === undefined) return false;
  let identity = owner;
  if (owner === recoveryMarker) {
    try {
      identity = readlinkSync(join(path, owner));
    } catch (error) {
      if (codeOf(error) === "ENOENT" || codeOf(error) === "EINVAL")
        return false;
      throw error;
    }
  }
  const pid = Number(/^([1-9]\d*)-[a-f0-9-]{36}$/.exec(identity)?.[1]);
  if (!Number.isInteger(pid) || pid > 2_147_483_647) return false;
  try {
    process.kill(pid, 0);
  } catch (error) {
    if (codeOf(error) === "EPERM") return false;
    if (codeOf(error) !== "ESRCH") throw error;
    // Transfer the exact marker first so only one waiter can remove the lock.
    try {
      renameSync(join(path, owner), join(path, claimant));
    } catch (renameError) {
      if (codeOf(renameError) === "ENOENT") return false;
      throw renameError;
    }
    retireLock(path, claimant);
  }
  return false;
}

export async function enterIntegrationQueue(
  path = lockPath,
): Promise<Disposable | undefined> {
  if (
    process.env.CI === "true" &&
    process.env.QUATILO_SKIP_INTEGRATION_LOCK === "1"
  )
    return;

  const owner = `${process.pid}-${randomUUID()}`;
  let waiting = false;
  for (;;) {
    try {
      mkdirSync(path, { mode: 0o700 });
      break;
    } catch (error) {
      if (codeOf(error) !== "EEXIST") throw error;
    }
    if (recoverOrphan(path, owner, !waiting)) return;
    if (!waiting) {
      console.error(`Waiting for the integration queue at ${path}`);
      waiting = true;
    }
    await Bun.sleep(250);
  }

  try {
    mkdirSync(join(path, owner), { mode: 0o700 });
  } catch (error) {
    rmdirSync(path);
    throw error;
  }
  return { [Symbol.dispose]: () => retireLock(path, owner) };
}

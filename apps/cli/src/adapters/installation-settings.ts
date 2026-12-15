import { constants } from "node:fs";
import { lstat, mkdtemp, open, rename, rm } from "node:fs/promises";
import { join } from "node:path";
import type { InstallationView } from "../domain/doctor";
import {
  type InstallationSettings,
  parseInstallationSettings,
  serviceAddress,
  serviceOn,
} from "../domain/installation-settings";
import type { Channel } from "../domain/version";
import { files } from "./files";
import { privateRoot, syncDirectory } from "./private-root";

export async function readInstallationSettings(
  data: string,
): Promise<InstallationSettings | null> {
  const root = await privateRoot(data);
  if (!root) return null;
  try {
    const file = await open(
      join(root, "installation.json"),
      constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK,
    );
    try {
      const uid = process.getuid?.();
      const info = await file.stat({ bigint: true });
      if (
        uid === undefined ||
        !info.isFile() ||
        info.uid !== BigInt(uid) ||
        (info.mode & 0o077n) !== 0n ||
        info.size > 64n * 1024n
      )
        return null;
      const buffer = new Uint8Array(Number(info.size));
      let offset = 0;
      while (offset < buffer.length) {
        const part = await file.read(
          buffer,
          offset,
          buffer.length - offset,
          offset,
        );
        if (part.bytesRead === 0) return null;
        offset += part.bytesRead;
      }
      const extra = new Uint8Array(1);
      if ((await file.read(extra, 0, 1, offset)).bytesRead !== 0) return null;
      const after = await file.stat({ bigint: true });
      if (
        info.dev !== after.dev ||
        info.ino !== after.ino ||
        info.size !== after.size ||
        info.mtimeNs !== after.mtimeNs ||
        info.ctimeNs !== after.ctimeNs
      )
        return null;
      return parseInstallationSettings(
        JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(buffer)),
      );
    } finally {
      await file.close();
    }
  } catch {
    return null;
  }
}

/** Replaces `installation.json` atomically, readable only by its owner. */
export async function writeInstallationSettings(
  root: string,
  settings: InstallationSettings,
): Promise<void> {
  if (
    !parseInstallationSettings(settings) ||
    (await privateRoot(root)) !== root
  )
    throw new Error("invalid installation settings or directory");
  const temporary = await mkdtemp(join(root, ".settings-"));
  try {
    const path = join(temporary, "installation.json");
    const file = await open(path, "wx", 0o600);
    try {
      await file.writeFile(JSON.stringify(settings));
      await file.sync();
    } finally {
      await file.close();
    }
    await rename(path, join(root, "installation.json"));
    await syncDirectory(root);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export function updateReleaseRepository(
  root: string,
  settings: InstallationSettings,
  repository: string,
): Promise<void> {
  return updateInstallationSettings(root, settings, {
    ...settings,
    repository,
  });
}

/** Records the channel `upgrade` follows: "test", or stable by removing the field. */
export function updateReleaseChannel(
  root: string,
  settings: InstallationSettings,
  channel: Channel,
): Promise<void> {
  const { channel: _, ...rest } = settings;
  return updateInstallationSettings(
    root,
    settings,
    channel === "test" ? { ...rest, channel } : rest,
  );
}

/** Records the log rotation agent added to an installation that lacked one. */
export function updateLogRotation(
  root: string,
  settings: InstallationSettings,
  logRotation: NonNullable<InstallationSettings["logRotation"]>,
): Promise<void> {
  return updateInstallationSettings(root, settings, {
    ...settings,
    logRotation,
  });
}

async function updateInstallationSettings(
  root: string,
  settings: InstallationSettings,
  changed: InstallationSettings,
): Promise<void> {
  const next = parseInstallationSettings(changed);
  if (!next || (await privateRoot(root)) !== root)
    throw new Error("invalid installation settings or directory");
  if (JSON.stringify(next) === JSON.stringify(settings)) return;
  await writeInstallationSettings(root, next);
}

/**
 * What a data folder holds, for `doctor`: nothing when it has no
 * `installation.json`, an invalid installation when that file or its state
 * cannot be read, otherwise the services its settings record and their ports.
 */
export async function readInstallationView(
  data: string,
): Promise<InstallationView> {
  try {
    await lstat(join(data, "installation.json"));
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "ENOENT"
      ? { kind: "none" }
      : { kind: "invalid" };
  }
  const settings = await readInstallationSettings(data);
  const state = settings && (await files.readState(data));
  if (!settings || !state) return { kind: "invalid" };
  const services = settings.services.map((service) => service.program);
  // A web app that is off has no port to check. Settings from before
  // addresses were recorded give the web app's loopback probe instead.
  const web = !serviceOn(settings, "studio-web")
    ? null
    : (serviceAddress(settings, "studio-web")?.port ??
      Number(
        settings.healthUrls
          .map((address) => URL.parse(address))
          .find((url) => url?.port)?.port ?? Number.NaN,
      ));
  return {
    kind: "installation",
    workspace: settings.workspace,
    credentials: settings.credentials,
    services,
    ports: {
      studio: services.includes("studio") ? state.port : null,
      database: state.databasePort,
      web: web === null || Number.isNaN(web) ? null : web,
    },
  };
}

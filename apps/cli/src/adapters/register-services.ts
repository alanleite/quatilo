import { lstat, mkdir, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type {
  InstallationSettings,
  ServiceCommand,
} from "../domain/installation-settings";
import {
  logFiles,
  rotationInterval,
  rotationLabel,
  rotationProgram,
} from "../domain/lifecycle.ts";
import { syncDirectory } from "./private-root";
import { runSupervisorCommand } from "./supervisor";

const xml = (text: string) =>
  `<string>${text.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;")}</string>`;
const unitValue = (text: string) =>
  `"${text.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("%", "%%").replaceAll("$", "$$")}"`;

const definitionDirectory = (manager: InstallationSettings["manager"]) =>
  manager === "systemd"
    ? join(
        process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
        "systemd/user",
      )
    : join(homedir(), "Library/LaunchAgents");

/** The unit an installation registers for a program. */
export function serviceEntry(
  manager: InstallationSettings["manager"],
  id: string,
  program: InstallationSettings["services"][number]["program"],
): InstallationSettings["services"][number] {
  const unit = `quatilo-${id}-${program}${manager === "systemd" ? ".service" : ""}`;
  return {
    program,
    unit,
    ...(manager === "launchd"
      ? { definition: join(definitionDirectory(manager), `${unit}.plist`) }
      : {}),
  };
}

/** The path of the definition the installation writes for a unit. */
export const definitionPath = (
  manager: InstallationSettings["manager"],
  unit: string,
) =>
  join(
    definitionDirectory(manager),
    manager === "systemd" ? unit : `${unit}.plist`,
  );

const plistHeader = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">',
  '<plist version="1.0"><dict>',
];

const digest = (text: string) =>
  new Bun.CryptoHasher("sha256").update(text).digest("hex");

function rotationDefinition(data: string, unit: string) {
  const [out, err] = logFiles(data, rotationProgram) as readonly [
    string,
    string,
  ];
  const argv = [
    join(data, "current", "quatilo"),
    "logs",
    "--rotate",
    "--data",
    data,
  ];
  return [
    ...plistHeader,
    `<key>Label</key>${xml(unit)}`,
    `<key>ProgramArguments</key><array>${argv.map(xml).join("")}</array>`,
    "<key>RunAtLoad</key><true/>",
    `<key>StartInterval</key><integer>${rotationInterval}</integer>`,
    `<key>StandardOutPath</key>${xml(out)}`,
    `<key>StandardErrorPath</key>${xml(err)}`,
    "</dict></plist>\n",
  ].join("\n");
}

export async function verifyRotationDefinition(
  data: string,
  settings: InstallationSettings,
) {
  const entry = settings.logRotation;
  if (!entry) return true;
  const expected = rotationDefinition(data, entry.unit);
  return (
    entry.definition === definitionPath("launchd", entry.unit) &&
    entry.definitionDigest === digest(expected) &&
    (await Bun.file(entry.definition).text()) === expected
  );
}

/** Writes the rotation agent of an installation, or reuses the identical file an interrupted attempt left. */
export async function ensureLogRotationDefinition(data: string, id: string) {
  const unit = rotationLabel(id);
  const definition = definitionPath("launchd", unit);
  const text = rotationDefinition(data, unit);
  const existing = Bun.file(definition);
  if ((await existing.exists()) && (await existing.text()) === text)
    return { unit, definition, definitionDigest: digest(text) };
  await mkdir(definitionDirectory("launchd"), { mode: 0o700, recursive: true });
  return registerLogRotation(data, id);
}

export async function registerLogRotation(data: string, id: string) {
  const unit = rotationLabel(id);
  const definition = definitionPath("launchd", unit);
  const text = rotationDefinition(data, unit);
  await writeFile(definition, text, { mode: 0o600, flag: "wx" });
  await syncDirectory(definitionDirectory("launchd"));
  return { unit, definition, definitionDigest: digest(text) };
}

export async function loadLogRotation(settings: InstallationSettings) {
  const entry = settings.logRotation;
  if (!entry || !settings.domain) return false;
  return (
    (
      await runSupervisorCommand([
        "launchctl",
        "bootstrap",
        settings.domain,
        entry.definition,
      ])
    ).code === 0
  );
}

/**
 * Removes a stopped unit's definition, only at the path the installation
 * writes, and reloads the user manager on systemd.
 */
export async function removeServiceDefinition(
  settings: InstallationSettings,
  entry: InstallationSettings["services"][number],
): Promise<boolean> {
  const path = definitionPath(settings.manager, entry.unit);
  if (settings.manager === "launchd" && entry.definition !== path) return false;
  try {
    const info = await lstat(path).catch(() => null);
    if (info && !info.isFile()) return false;
    await rm(path, { force: true });
    await syncDirectory(definitionDirectory(settings.manager));
  } catch {
    return false;
  }
  return (
    settings.manager !== "systemd" ||
    (await runSupervisorCommand(["systemctl", "--user", "daemon-reload"]))
      .code === 0
  );
}

export async function registerServices(
  data: string,
  settings: InstallationSettings,
  services: readonly ServiceCommand[],
): Promise<InstallationSettings | null> {
  const systemd = settings.manager === "systemd";
  const directory = definitionDirectory(settings.manager);
  await mkdir(directory, { mode: 0o700, recursive: true });
  const definitions: InstallationSettings["services"] = [];
  for (const service of services) {
    const definition = settings.services.find(
      (entry) => entry.program === service.program,
    );
    if (!definition) return null;
    const path = join(
      directory,
      systemd ? definition.unit : `${definition.unit}.plist`,
    );
    if (!systemd && path !== definition.definition) return null;
    const argv = [
      join(data, "current", "quatilo"),
      "serve",
      service.program,
      ...service.args,
      ...(service.program === "runner"
        ? ["--control", settings.runnerControl ?? ""]
        : []),
    ];
    const env = { PATH: process.env.PATH ?? "/usr/bin:/bin", ...service.env };
    if (
      [...argv, ...Object.values(env)].some((value) =>
        [...value].some((character) => character.charCodeAt(0) < 32),
      )
    )
      return null;
    const body = systemd
      ? [
          "[Unit]",
          `Description=Quatilo ${service.program}`,
          "StartLimitIntervalSec=0",
          "[Service]",
          "Type=exec",
          `ExecStart=${argv.map(unitValue).join(" ")}`,
          ...Object.entries(env).map(
            ([key, value]) => `Environment=${unitValue(`${key}=${value}`)}`,
          ),
          "Restart=on-failure",
          "RestartSec=5s",
          "[Install]",
          "WantedBy=default.target",
        ].join("\n")
      : [
          ...plistHeader,
          `<key>Label</key>${xml(definition.unit)}`,
          `<key>ProgramArguments</key><array>${argv.map(xml).join("")}</array>`,
          `<key>EnvironmentVariables</key><dict>${Object.entries(env)
            .map(([key, value]) => `<key>${key}</key>${xml(value)}`)
            .join("")}</dict>`,
          "<key>RunAtLoad</key><true/>",
          "<key>KeepAlive</key><true/>",
          `<key>StandardOutPath</key>${xml(join(data, `${service.program}.out.log`))}`,
          `<key>StandardErrorPath</key>${xml(join(data, `${service.program}.err.log`))}`,
          "</dict></plist>",
        ].join("\n");
    const text = `${body}\n`;
    await writeFile(path, text, { mode: 0o600, flag: "wx" });
    definitions.push({
      ...definition,
      definitionDigest: digest(text),
    });
  }
  await syncDirectory(directory);
  if (
    systemd &&
    (await runSupervisorCommand(["systemctl", "--user", "daemon-reload"]))
      .code !== 0
  )
    return null;
  return { ...settings, services: definitions };
}

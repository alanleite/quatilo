import { expect, test } from "bun:test";
import {
  addressFromArgs,
  healthChecks,
  healthUrl,
  type InstallationSettings,
  managedUnits,
  parseInstallationSettings,
  serviceAddress,
  serviceOn,
  withoutService,
  withService,
} from "../src/domain/installation-settings";

const settings = {
  version: 1,
  repository: "example/quatilo",
  workspace: "/workspace",
  credentials: "/credentials",
  manager: "systemd",
  services: [
    { program: "runner", unit: "quatilo-runner.service" },
    { program: "studio", unit: "quatilo-studio.service" },
  ],
  runnerConfig: "/data/runner.json",
  runnerControl: "/data/private/runner.sock",
  healthUrls: ["http://127.0.0.1:4310/"],
  extraPaths: [],
} satisfies InstallationSettings;

test("accepts explicit local installation settings", () => {
  expect(parseInstallationSettings(settings)).toEqual(settings);
});

test("refuses ambiguous services, missing Runner control and unsafe health checks", () => {
  for (const value of [
    { ...settings, services: [...settings.services, settings.services[0]] },
    { ...settings, runnerControl: undefined },
    { ...settings, workspace: "/workspace/../other" },
    { ...settings, repository: "../other" },
    { ...settings, healthUrls: ["http://192.0.2.10/"] },
    { ...settings, manager: "launchd" },
    { ...settings, extra: true },
  ])
    expect(parseInstallationSettings(value)).toBeNull();
});

const web = {
  program: "studio-web",
  unit: "quatilo-web.service",
} as const;
const installed = {
  ...settings,
  services: [...settings.services, web],
  studioUrl: "http://127.0.0.1:4310",
  healthUrls: ["http://127.0.0.1:4320/"],
} satisfies InstallationSettings;

test("settings written before services could be turned off list the web app, so it is on", () => {
  const parsed = parseInstallationSettings(installed);
  expect(parsed).toEqual(installed);
  if (!parsed) throw new Error("unreadable");
  expect(serviceOn(parsed, "studio-web")).toBe(true);
  expect(serviceAddress(parsed, "studio-web")).toBeNull();
  expect(serviceOn(settings, "studio-web")).toBe(false);
});

test("records an optional service's address only on loopback or a wildcard", () => {
  for (const host of ["127.0.0.1", "0.0.0.0", "::1", "::"])
    expect(
      parseInstallationSettings({
        ...installed,
        addresses: { "studio-web": { host, port: 4320 } },
      }),
    ).not.toBeNull();
  for (const addresses of [
    { "studio-web": { host: "192.0.2.10", port: 4320 } },
    { "studio-web": { host: "127.0.0.1", port: 0 } },
    { dashboard: { host: "127.0.0.1", port: 4360 } },
  ])
    expect(parseInstallationSettings({ ...installed, addresses })).toBeNull();
});

test("turning a service off unlists it, drops its health check and keeps its address", () => {
  const address = { host: "::", port: 4320 } as const;
  const withIpv6 = { ...installed, healthUrls: ["http://[::1]:4320/"] };
  const off = withoutService(withIpv6, "studio-web", address);
  expect(off.services).toEqual(settings.services);
  expect(off.healthUrls).toEqual([]);
  expect(serviceOn(off, "studio-web")).toBe(false);
  expect(serviceAddress(off, "studio-web")).toEqual(address);
  expect(parseInstallationSettings(off)).toEqual(off);
  const on = withService(off, web, address);
  expect(on.services).toEqual(withIpv6.services);
  expect(on.healthUrls).toEqual(withIpv6.healthUrls);
  expect(serviceAddress(on, "studio-web")).toEqual(address);
  expect(withService(on, web, address)).toEqual(on);
});

test("a wildcard address is checked on the matching loopback", () => {
  expect(healthUrl({ host: "0.0.0.0", port: 4320 })).toBe(
    "http://127.0.0.1:4320/",
  );
  expect(healthUrl({ host: "::", port: 4320 })).toBe("http://[::1]:4320/");
});

test("reads a registered service's address from its arguments, once each", () => {
  expect(
    addressFromArgs(["--studio", "x", "--host", "0.0.0.0", "--port", "4390"]),
  ).toEqual({ host: "0.0.0.0", port: 4390 });
  for (const args of [
    ["--host", "0.0.0.0"],
    ["--host", "192.0.2.10", "--port", "4390"],
    ["--host", "::", "--port", "4390", "--port", "4391"],
    ["--host", "::", "--port", "x"],
  ])
    expect(addressFromArgs(args)).toBeNull();
});

test("supervision and health derive from the recorded services", () => {
  expect(managedUnits(installed).map(({ program }) => program)).toEqual([
    "studio",
    "studio-web",
  ]);
  expect(healthChecks(installed)).toEqual([
    { address: "http://127.0.0.1:4320/", unauthorized: false },
    { address: "http://127.0.0.1:4310/catalog", unauthorized: true },
  ]);
  const off = withoutService(installed, "studio-web", {
    host: "127.0.0.1",
    port: 4320,
  });
  expect(managedUnits(off).map(({ program }) => program)).toEqual(["studio"]);
  expect(healthChecks(off)).toEqual([
    { address: "http://127.0.0.1:4310/catalog", unauthorized: true },
  ]);
});

test("reads the test channel an earlier release recorded, and nothing else", () => {
  expect(parseInstallationSettings({ ...settings, channel: "test" })).toEqual({
    ...settings,
    channel: "test",
  });
  for (const channel of ["stable", "edge", "", null])
    expect(parseInstallationSettings({ ...settings, channel })).toBeNull();
});

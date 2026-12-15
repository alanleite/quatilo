import { expect, test } from "bun:test";
import {
  ensureLogRotation,
  logs,
  rotateLogs,
  status,
  uninstall,
} from "../src/app/lifecycle.ts";
import type { InstallationSettings } from "../src/domain/installation-settings.ts";
import { containerName } from "../src/domain/state.ts";
import { createFakeDocker } from "../src/testing/docker.fake.ts";
import { sampleJournal, sampleState } from "../src/testing/files.contract.ts";
import { createFakeFiles } from "../src/testing/files.fake.ts";
import { createFakeHttpProbe } from "../src/testing/http-probe.fake.ts";
import { createFakeLogFiles } from "../src/testing/log-files.fake.ts";
import { createFakeProcesses } from "../src/testing/processes.fake.ts";
import { createFakeServiceManager } from "../src/testing/service-manager.fake.ts";

const data = "/test/install";
const state = {
  ...sampleState,
  workspace: "/test/workspace",
  credentials: "/test/credentials",
};
const name = containerName(state);
const runnerUnit = `quatilo-${state.id}-runner.service`;
const studioUnit = `quatilo-${state.id}-studio.service`;
const dashboardUnit = `quatilo-${state.id}-dashboard.service`;
const catalog = "http://127.0.0.1:4310/catalog";
const dashboard = "http://127.0.0.1:4360/";
const settings: InstallationSettings = {
  version: 1,
  repository: "example/quatilo",
  manager: "systemd",
  workspace: state.workspace,
  credentials: state.credentials,
  runnerControl: `${data}/runner.sock`,
  runnerConfig: `${data}/runner.json`,
  studioUrl: "http://127.0.0.1:4310",
  healthUrls: [dashboard],
  extraPaths: [],
  services: [
    { program: "studio", unit: studioUnit },
    { program: "runner", unit: runnerUnit },
    { program: "dashboard", unit: dashboardUnit },
  ],
};

const macSettings: InstallationSettings = {
  ...settings,
  manager: "launchd",
  domain: "gui/501",
  logRotation: {
    unit: `quatilo-${state.id}-log-rotation`,
    definition: "/test/LaunchAgents/rotation.plist",
    definitionDigest: "a".repeat(64),
  },
};

function fixture() {
  const disk = createFakeFiles(
    [data, state.workspace, state.credentials],
    [`${data}/studio.out.log`],
  );
  const database = createFakeDocker();
  database.state.containers.add(name);
  database.state.volumes.add(name);
  const services = createFakeServiceManager();
  for (const { unit } of settings.services)
    services.states.set(unit, { kind: "running", pid: 42 });
  const http = createFakeHttpProbe();
  http.statuses.set(catalog, 401);
  http.statuses.set(dashboard, 200);
  const output: string[] = [];
  const print = (line: string) => {
    output.push(line);
  };
  const version = {
    version: null,
    commit: "a".repeat(40),
    timestamp: "2026-12-15T12:00:00Z",
  };
  const observe = {
    docker: database.docker,
    manager: services.manager,
    files: disk.files,
    http: http.http,
    runner: {
      pid: async () => 42,
      request: async () => "active" as const,
      fence: async () => "clear" as const,
    },
    version: async () => version,
    cli: { kind: "source" } as const,
    print,
  };
  return { disk, database, services, http, output, print, observe };
}

test("status reads only recorded services and leaves a healthy installation untouched", async () => {
  const h = fixture();
  const written = [...h.disk.written];
  expect(await status(h.observe, { data, settings, state })).toBe(0);
  const output = h.output.join("\n");
  expect(output).toContain("Studio web app: off");
  expect(output).toContain(`Workspace: ${state.workspace}`);
  expect(output).toContain(`Credentials: ${state.credentials}`);
  expect(output).toContain(`Dashboard: running, pid 42 (${dashboardUnit})`);
  expect(output).toContain(`Health ${dashboard}: answers 200`);
  expect(output).toContain(`Health ${catalog}: answers 401`);
  expect(output).toContain(
    `Version: release-${"a".repeat(40)} (commit ${"a".repeat(40)}, built 2026-12-15T12:00:00Z)`,
  );
  expect(output).toContain("CLI: quatilo development build (source checkout)");
  expect(output).toContain("active (busy or idle not reported)");
  expect(output).toContain(`127.0.0.1:${state.databasePort}`);
  expect(h.services.removed).toEqual([]);
  expect(h.database.state.containers.has(name)).toBe(true);
  expect(h.database.state.volumes.has(name)).toBe(true);
  expect([...h.disk.written]).toEqual(written);
});

test("status fails for bad HTTP, an invalid journal, missing version and unknown Docker", async () => {
  const h = fixture();
  h.http.statuses.set(catalog, 200);
  h.http.statuses.delete(dashboard);
  h.database.state.answers = false;
  h.services.states.set(studioUnit, { kind: "stopped" });
  h.disk.written.set(`${data}/upgrade-journal.json`, "invalid");
  expect(
    await status(
      { ...h.observe, version: async () => null },
      { data, settings, state },
    ),
  ).toBe(1);
  const output = h.output.join("\n");
  expect(output).toContain("the installed release cannot be read");
  expect(output).toContain("the upgrade journal cannot be read");
  expect(output).toContain("cannot be read (configured port");
  expect(output).toContain(`${studioUnit} is stopped`);
  expect(output).toContain(`Health ${catalog}: answers 200`);
  expect(output).toContain(`Health ${dashboard}: does not answer`);
});

test("status distinguishes a safely observed drain from a socket for a different Runner", async () => {
  const h = fixture();
  const held = { ...h.observe.runner, fence: async () => "held" as const };
  expect(
    await status({ ...h.observe, runner: held }, { data, settings, state }),
  ).toBe(1);
  expect(h.output.join("\n")).toContain("draining or held");
  expect(
    await status(
      {
        ...h.observe,
        runner: { ...held, request: async () => "drained" },
      },
      { data, settings, state },
    ),
  ).toBe(1);
  expect(h.output.join("\n")).toContain("drained: it finished its runs");
  expect(
    await status(
      {
        ...h.observe,
        runner: {
          ...held,
          pid: async () => 43,
          async request() {
            throw new Error("unsafe Runner status request");
          },
        },
      },
      { data, settings, state },
    ),
  ).toBe(1);
  expect(h.output.join("\n")).toContain("belongs to pid 43");
});

test("status checks a recorded rotation job and tolerates older macOS installations", async () => {
  const h = fixture();
  expect(
    await status(h.observe, {
      data,
      state,
      settings: { ...macSettings, logRotation: undefined },
    }),
  ).toBe(0);
  expect(h.output.join("\n")).toContain("warning  Log rotation:");
  expect(await status(h.observe, { data, state, settings: macSettings })).toBe(
    1,
  );
  const rotation = macSettings.logRotation?.unit ?? "";
  h.services.states.set(rotation, { kind: "loaded" });
  expect(await status(h.observe, { data, state, settings: macSettings })).toBe(
    0,
  );
  expect(h.output.join("\n")).toContain(
    "rotates the log files every 60 minutes",
  );
});

test("logs streams the selected unit or files and refuses off and unknown programs", async () => {
  const h = fixture();
  const fake = createFakeProcesses();
  const ports = {
    files: h.disk.files,
    processes: fake.processes,
    report: h.print,
  };
  expect(
    await logs(
      ports,
      { data, settings },
      { service: "dashboard", lines: 25, follow: true },
    ),
  ).toBe(0);
  expect(fake.ran[0]?.command).toEqual([
    "journalctl",
    "--user-unit",
    dashboardUnit,
    "--lines",
    "25",
    "--no-pager",
    "--follow",
  ]);
  expect(
    await logs(
      ports,
      { data, settings: macSettings },
      { service: "studio", lines: 100, follow: false },
    ),
  ).toBe(0);
  expect(fake.ran[1]?.command).toEqual([
    "tail",
    "-n",
    "100",
    `${data}/studio.out.log`,
  ]);
  expect(
    await logs(
      ports,
      { data, settings: macSettings },
      { service: "studio", lines: 5, follow: true },
    ),
  ).toBe(0);
  expect(fake.ran[2]?.command).toEqual([
    "tail",
    "-n",
    "5",
    "-F",
    `${data}/studio.out.log`,
    `${data}/studio.err.log`,
  ]);
  expect(
    await logs(
      ports,
      { data, settings: macSettings },
      { service: "runner", lines: 10, follow: false },
    ),
  ).toBe(0);
  expect(
    await logs(
      ports,
      { data, settings },
      { service: "studio-web", lines: 10, follow: false },
    ),
  ).toBe(2);
  expect(
    await logs(
      ports,
      { data, settings },
      { service: "bogus", lines: 10, follow: false },
    ),
  ).toBe(2);
  expect(fake.ran).toHaveLength(3);
  expect(h.output).toContain("The Studio web app is off in this installation");
  expect(h.output).toContain("No recorded service named bogus");
});

test("rotation follows recorded services and does nothing when the installation is locked", async () => {
  const h = fixture();
  const diskLogs = createFakeLogFiles();
  const paths = [
    `${data}/studio.out.log`,
    `${data}/dashboard.err.log`,
    `${data}/log-rotation.err.log`,
  ];
  for (const path of [...paths, `${data}/studio-web.out.log`])
    diskLogs.texts.set(path, "x".repeat(10 * 1024 * 1024 + 1));
  const ports = {
    files: h.disk.files,
    readSettings: async () => macSettings,
    logs: diskLogs.logs,
    report: h.print,
  };
  expect(
    await rotateLogs({ ...ports, readSettings: async () => settings }, data),
  ).toBe(2);
  const lock = await h.disk.files.lockUpgrade(data);
  expect(await rotateLogs(ports, data)).toBe(0);
  expect(diskLogs.rotated).toEqual([]);
  if (lock.kind === "locked") await lock.release();
  expect(await rotateLogs(ports, data)).toBe(0);
  expect(diskLogs.rotated).toEqual(paths);
});

function removalFixture() {
  const h = fixture();
  const drains: boolean[] = [];
  const load = async () => ({
    settings,
    state,
    supervisor: {
      ...h.services.manager,
      async stopRunner({ force }: { readonly force: boolean }) {
        drains.push(force);
        h.services.states.set(runnerUnit, { kind: "stopped" });
        return "stopped" as const;
      },
    },
    runnerPid: async () => null,
    fenceToken: "a".repeat(64),
  });
  return {
    ...h,
    drains,
    load,
    remove: {
      docker: h.database.docker,
      files: h.disk.files,
      load,
      report: h.print,
    },
  };
}

test("uninstall drains first, preserves data, and can finish after a partial removal", async () => {
  const h = removalFixture();
  await h.disk.files.writeState(data, state);
  await h.disk.files.writeJson(`${data}/installation.json`, settings);
  await h.disk.files.writeSecret(`${data}/studio.out.log`, "synthetic log");
  await h.disk.files.writeSecret(
    `${data}/versions/manifest`,
    "synthetic version",
  );
  const written = [...h.disk.written];
  h.services.fails.add(dashboardUnit);
  expect(await uninstall(h.remove, data)).toBe(1);
  expect(h.drains).toEqual([false]);
  expect(h.services.removed).toEqual([runnerUnit, studioUnit]);
  expect(h.database.state.containers.has(name)).toBe(true);
  h.services.fails.clear();
  expect(await uninstall(h.remove, data)).toBe(0);
  expect(await uninstall(h.remove, data)).toBe(0);
  expect(h.drains).toEqual([false]);
  expect(h.database.state.containers.has(name)).toBe(false);
  expect(h.database.state.volumes.has(name)).toBe(true);
  expect([...h.disk.folders]).toEqual([
    data,
    state.workspace,
    state.credentials,
  ]);
  expect(await h.disk.files.readState(data)).toEqual(state);
  expect([...h.disk.written]).toEqual(written);
  expect(h.output.join("\n")).toContain(`Kept:\n- the database volume ${name}`);
});

test("uninstall refuses while the lock is held or an upgrade is unfinished or unreadable", async () => {
  const h = removalFixture();
  const lock = await h.disk.files.lockUpgrade(data);
  expect(await uninstall(h.remove, data)).toBe(1);
  if (lock.kind === "locked") await lock.release();
  h.disk.written.set(`${data}/upgrade-journal.json`, {
    ...sampleJournal,
    phase: "migrating",
  });
  expect(await uninstall(h.remove, data)).toBe(1);
  h.disk.written.set(`${data}/upgrade-journal.json`, "invalid");
  expect(await uninstall(h.remove, data)).toBe(1);
  expect(h.drains).toEqual([]);
  expect(h.services.removed).toEqual([]);
  expect(h.database.state.containers.has(name)).toBe(true);
});

test("uninstall leaves other services and the container alone when the Runner cannot drain", async () => {
  const h = removalFixture();
  const loaded = await h.load();
  expect(
    await uninstall(
      {
        ...h.remove,
        load: async () => ({
          ...loaded,
          supervisor: {
            ...loaded.supervisor,
            stopRunner: async () => "failed",
          },
        }),
      },
      data,
    ),
  ).toBe(1);
  expect(h.services.removed).toEqual([]);
  expect(h.database.state.containers.has(name)).toBe(true);
});

function rotationHarness(initial: InstallationSettings | null) {
  const services = createFakeServiceManager();
  const lines: string[] = [];
  const calls: string[] = [];
  let saved = initial;
  let loads = true;
  const entry = macSettings.logRotation;
  if (!entry) throw new Error("fixture needs a rotation agent");
  const ports = {
    read: async () => saved,
    register: async () => {
      calls.push("register");
      return entry;
    },
    save: async (
      current: InstallationSettings,
      logRotation: NonNullable<InstallationSettings["logRotation"]>,
    ) => {
      calls.push("save");
      saved = { ...current, logRotation };
    },
    state: services.manager.state,
    load: async (current: InstallationSettings) => {
      calls.push(`load:${current.logRotation?.unit}`);
      if (loads) services.states.set(entry.unit, { kind: "loaded" } as const);
      return loads;
    },
    report: (line: string) => {
      lines.push(line);
    },
  };
  return {
    ports,
    calls,
    lines,
    services,
    entry,
    saved: () => saved,
    failLoad: () => {
      loads = false;
    },
  };
}

test("upgrade gives a macOS installation made before rotation its agent", async () => {
  const h = rotationHarness({ ...macSettings, logRotation: undefined });
  expect(await ensureLogRotation(h.ports)).toBe("ready");
  expect(h.calls).toEqual(["register", "save", `load:${h.entry.unit}`]);
  expect(h.saved()?.logRotation).toEqual(h.entry);
  expect(h.lines).toEqual([`Log rotation: added ${h.entry.unit}`]);
  h.calls.length = 0;
  expect(await ensureLogRotation(h.ports)).toBe("ready");
  expect(h.calls).toEqual([]);
});

test("a recorded agent launchd lost is loaded again, and a failed load is reported", async () => {
  const h = rotationHarness(macSettings);
  h.failLoad();
  expect(await ensureLogRotation(h.ports)).toBe("failed");
  expect(h.calls).toEqual([`load:${h.entry.unit}`]);
  expect(h.lines).toEqual([
    `Log rotation: ${h.entry.unit} could not be loaded`,
  ]);
});

test("Linux installations and unreadable settings are left alone", async () => {
  for (const initial of [settings, null]) {
    const h = rotationHarness(initial);
    expect(await ensureLogRotation(h.ports)).toBe("skipped");
    expect(h.calls).toEqual([]);
  }
});

test("a failure while adding the agent is reported, never thrown", async () => {
  const h = rotationHarness({ ...macSettings, logRotation: undefined });
  const ports = {
    ...h.ports,
    register: async (): Promise<never> => {
      throw new Error("disk full");
    },
  };
  expect(await ensureLogRotation(ports)).toBe("failed");
  expect(h.lines).toEqual(["Log rotation: the agent could not be added"]);
  expect(h.saved()?.logRotation).toBeUndefined();
});

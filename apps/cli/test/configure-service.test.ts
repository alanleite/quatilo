import { expect, test } from "bun:test";
import {
  type ConfigureServiceInput,
  configureService,
} from "../src/app/configure-service";
import {
  type InstallationSettings,
  serviceAddress,
  serviceOn,
} from "../src/domain/installation-settings";

const web = {
  program: "studio-web",
  unit: "quatilo-a-studio-web.service",
} as const;
const on: InstallationSettings = {
  version: 1,
  repository: "example/quatilo",
  workspace: "/ws",
  credentials: "/creds",
  manager: "systemd",
  services: [
    { program: "studio", unit: "quatilo-a-studio.service" },
    { program: "runner", unit: "quatilo-a-runner.service" },
    web,
    { program: "orchestrator", unit: "quatilo-a-orchestrator.service" },
  ],
  runnerConfig: "/data/runner.json",
  runnerControl: "/data/r.sock",
  studioUrl: "http://127.0.0.1:4310",
  healthUrls: ["http://127.0.0.1:4390/"],
  extraPaths: [],
  addresses: { "studio-web": { host: "127.0.0.1", port: 4390 } },
};
const off: InstallationSettings = {
  ...on,
  services: on.services.filter((entry) => entry.program !== "studio-web"),
  healthUrls: [],
};

function setup(
  options: Readonly<{
    stop?: boolean;
    remove?: boolean;
    busy?: boolean;
    problems?: readonly string[];
    register?: string;
    start?: boolean;
    healthy?: boolean;
  }> = {},
) {
  const operations: string[] = [];
  const reports: string[] = [];
  const saved: InstallationSettings[] = [];
  const checked: InstallationSettings[] = [];
  const validated: (readonly string[])[] = [];
  const run = (
    settings: InstallationSettings,
    rest: Partial<ConfigureServiceInput> & Pick<ConfigureServiceInput, "state">,
  ) =>
    configureService(
      {
        async stop(entry) {
          operations.push(`stop ${entry.unit}`);
          return options.stop ?? true;
        },
        async save(next) {
          operations.push("save");
          saved.push(next);
        },
        async remove(entry) {
          operations.push(`remove ${entry.unit}`);
          return options.remove ?? true;
        },
        async portFree(port, host) {
          operations.push(`port ${host} ${port}`);
          return !options.busy;
        },
        async validate(args) {
          operations.push("validate");
          validated.push(args);
          return options.problems ?? [];
        },
        async register() {
          operations.push("register");
          return options.register
            ? { problem: options.register }
            : { entry: { ...web, definitionDigest: "f".repeat(64) } };
        },
        async start(entry) {
          operations.push(`start ${entry.unit}`);
          return options.start ?? true;
        },
        async healthy(next) {
          operations.push("healthy");
          checked.push(next);
          return options.healthy ?? true;
        },
        report: (message) => reports.push(message),
      },
      {
        settings,
        program: "studio-web",
        reserved: [4310, 55433],
        workspace: "/ws",
        ...rest,
      },
    );
  return { operations, reports, saved, checked, validated, run };
}

test("off stops the web app before recording it off, then removes it and checks the rest", async () => {
  const s = setup();
  expect(await s.run(on, { state: "off" })).toBe(0);
  expect(s.operations).toEqual([
    `stop ${web.unit}`,
    "save",
    `remove ${web.unit}`,
    "healthy",
  ]);
  const [next] = s.saved;
  expect(next && serviceOn(next, "studio-web")).toBe(false);
  expect(next?.healthUrls).toEqual([]);
  expect(next && serviceAddress(next, "studio-web")).toEqual({
    host: "127.0.0.1",
    port: 4390,
  });
  expect(s.checked).toEqual(s.saved);
});

test("a web app that does not stop is never recorded off", async () => {
  const s = setup({ stop: false });
  expect(await s.run(on, { state: "off" })).toBe(1);
  expect(s.operations).toEqual([`stop ${web.unit}`]);
  expect(s.reports.join("\n")).toContain("settings are unchanged");
});

test("off and on when already so change nothing", async () => {
  const offAgain = setup();
  expect(await offAgain.run(off, { state: "off" })).toBe(0);
  const onAgain = setup();
  expect(await onAgain.run(on, { state: "on" })).toBe(0);
  expect(
    await onAgain.run(on, { state: "on", host: "127.0.0.1", port: 4390 }),
  ).toBe(0);
  expect([...offAgain.operations, ...onAgain.operations]).toEqual([]);
  expect(offAgain.reports).toEqual([
    "The Studio web app is already off; nothing changed",
  ]);
});

test("on with another address while on is refused without a change", async () => {
  const s = setup();
  expect(await s.run(on, { state: "on", port: 4391 })).toBe(2);
  expect(s.operations).toEqual([]);
  expect(s.reports.join("\n")).toContain("turn it off and on again");
});

test("settings from before this feature take the address from the registered arguments, and refuse when they cannot be read", async () => {
  const { addresses: _, ...old } = on;
  const fromArgs = setup();
  expect(
    await fromArgs.run(
      { ...old, healthUrls: ["http://[::1]:4399/"] },
      {
        state: "off",
        registeredArgs: ["--studio", "x", "--host", "::", "--port", "4399"],
      },
    ),
  ).toBe(0);
  expect(fromArgs.saved[0]?.addresses).toEqual({
    "studio-web": { host: "::", port: 4399 },
  });
  expect(fromArgs.saved[0]?.healthUrls).toEqual([]);
  const unreadable = setup();
  expect(await unreadable.run(old, { state: "off", registeredArgs: [] })).toBe(
    2,
  );
  expect(unreadable.operations).toEqual([]);
  expect(unreadable.reports.at(-1)).toContain("cannot be read");
});

test("on registers, records and starts the web app at the recorded address", async () => {
  const s = setup();
  expect(await s.run(off, { state: "on" })).toBe(0);
  expect(s.operations).toEqual([
    "port 127.0.0.1 4390",
    "validate",
    "register",
    "save",
    `start ${web.unit}`,
    "healthy",
  ]);
  expect(s.validated[0]).toEqual([
    "--studio",
    "http://127.0.0.1:4310",
    "--host",
    "127.0.0.1",
    "--port",
    "4390",
    "--workspace",
    "/ws",
  ]);
  const [next] = s.saved;
  expect(next && serviceOn(next, "studio-web")).toBe(true);
  expect(next?.healthUrls).toEqual(["http://127.0.0.1:4390/"]);
  expect(s.reports.at(-1)).toBe(
    "The Studio web app is on at http://127.0.0.1:4390",
  );
});

test("on takes a given address over the recorded one, and the defaults without either", async () => {
  const given = setup();
  expect(await given.run(off, { state: "on", host: "::", port: 4398 })).toBe(0);
  expect(given.saved[0]?.addresses?.["studio-web"]).toEqual({
    host: "::",
    port: 4398,
  });
  expect(given.saved[0]?.healthUrls).toEqual(["http://[::1]:4398/"]);
  const { addresses: _, ...bare } = off;
  const defaults = setup();
  expect(await defaults.run(bare, { state: "on" })).toBe(0);
  expect(defaults.operations[0]).toBe("port 127.0.0.1 4320");
});

test("on refuses a reserved or busy port, a failed validation and an existing definition before recording anything", async () => {
  for (const [options, port, says] of [
    [{}, 4310, "must differ"],
    [{}, 55433, "must differ"],
    [{ busy: true }, 4390, "port 4390 is in use on 127.0.0.1"],
    [{ problems: ["navigation: invalid"] }, 4390, "navigation: invalid"],
    [{ register: "A service definition already exists at /x" }, 4390, "/x"],
  ] as const) {
    const s = setup(options);
    expect(await s.run(off, { state: "on", port })).toBe(2);
    expect(s.operations).not.toContain("save");
    expect(s.operations.some((op) => op.startsWith("start"))).toBe(false);
    expect(s.reports.join("\n")).toContain(says);
  }
});

test("a web app that does not start healthy stays recorded on and is reported", async () => {
  for (const options of [{ start: false }, { healthy: false }]) {
    const s = setup(options);
    expect(await s.run(off, { state: "on" })).toBe(1);
    expect(s.saved.map((next) => serviceOn(next, "studio-web"))).toEqual([
      true,
    ]);
    expect(s.reports.at(-1)).toContain("did not start healthy");
  }
});

test("a definition that cannot be removed after the settings changed is reported", async () => {
  const s = setup({ remove: false });
  expect(await s.run(on, { state: "off" })).toBe(1);
  expect(s.operations).toEqual([
    `stop ${web.unit}`,
    "save",
    `remove ${web.unit}`,
  ]);
  expect(s.reports.at(-1)).toContain("remove it by hand");
});

test("the other services' health failing after off is reported", async () => {
  const s = setup({ healthy: false });
  expect(await s.run(on, { state: "off" })).toBe(1);
  expect(s.reports.at(-1)).toContain("not healthy");
});

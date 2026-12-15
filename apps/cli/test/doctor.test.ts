// `quatilo doctor` with fakes (specs/093-cli-doctor).
import { describe, expect, test } from "bun:test";
import { doctor } from "../src/app/doctor.ts";
import { prepareSessionImage } from "../src/app/session-image.ts";
import { isArgumentsRefused, parseCommand } from "../src/domain/command.ts";
import {
  credentialFiles,
  diskCheck,
  type InstallationView,
  installImageRefusal,
  line,
} from "../src/domain/doctor.ts";
import { createFakeDocker } from "../src/testing/docker.fake.ts";
import { createFakeFiles } from "../src/testing/files.fake.ts";
import { createFakeMachine } from "../src/testing/machine.fake.ts";
import { createFakeProcesses } from "../src/testing/processes.fake.ts";

const image = "ghcr.io/example/opencode@sha256:abc";
const secret = "sk-very-secret-key-value";
const workspace = "/w";
const credentials = "/c";
const repository = "/repo";

const opencode = {
  provider: {
    openrouter: {
      options: { apiKey: "{file:/run/secrets/ai-providers/openrouter}" },
    },
    "opencode-go": {
      options: { apiKey: "{file:/run/secrets/ai-providers/go-key}" },
    },
  },
};
const models = {
  version: 1,
  default: { model: "openrouter/a/b" },
  fallback: { model: "opencode-go/c" },
};

function machine(
  options: Readonly<{
    view?: InstallationView;
    platform?: "darwin" | "linux" | "other";
    workspace?: string | null;
    credentials?: string | null;
    port?: number | null;
    pull?: boolean;
    bundled?: boolean;
  }> = {},
) {
  const docker = createFakeDocker([image]);
  const processes = createFakeProcesses();
  const files = createFakeFiles(
    [workspace, `${workspace}/.opencode`, credentials],
    [
      `${workspace}/.opencode/.gitignore`,
      `${workspace}/catalog.yaml`,
      `${repository}/apps/studio/src/main.ts`,
      `${repository}/apps/orchestrator/src/main.ts`,
      `${repository}/apps/studio-web/src/main.ts`,
    ],
  );
  files.written.set(`${workspace}/models.yaml`, models);
  files.written.set(`${workspace}/opencode.json`, opencode);
  files.written.set(`${credentials}/openrouter`, `${secret}\n`);
  files.written.set(`${credentials}/go-key`, secret);
  const fakeMachine = createFakeMachine({
    systemd: true,
    lingering: ["ana"],
    dockerDesktop: false,
    colima: true,
  });
  const printed: string[] = [];
  const run = () =>
    doctor(
      {
        docker: docker.docker,
        processes: processes.processes,
        files: files.files,
        machine: fakeMachine.machine,
        installation: async () => options.view ?? { kind: "none" },
        print: (text) => printed.push(text),
      },
      {
        platform: options.platform ?? "linux",
        user: "ana",
        data: "/home/ana/.quatilo",
        workspace:
          options.workspace === undefined ? workspace : options.workspace,
        credentials:
          options.credentials === undefined ? credentials : options.credentials,
        port: options.port ?? null,
        databasePort: null,
        webPort: null,
        webHost: null,
        pull: options.pull ?? false,
        image,
        repository,
        bundled: options.bundled ?? false,
      },
    );
  return { docker, processes, files, fakeMachine, printed, run };
}

const lineOf = (printed: readonly string[], subject: string) =>
  printed.find((text) => text.includes(`  ${subject}:`));

describe("quatilo doctor", () => {
  test("a ready machine prints one ok line per check and exits 0", async () => {
    const m = machine();
    expect(await m.run()).toBe(0);
    expect(m.printed.at(-1)).toBe("0 problems, 0 warnings");
    const checks = m.printed.slice(0, -1);
    expect(checks.every((text) => text.startsWith("ok "))).toBe(true);
    for (const subject of [
      "Docker",
      "Session image",
      "Disk",
      "Port 4310",
      "Port 4320",
      "Port 55433",
      "Linger",
      "Workspace",
      "Workspace for Studio",
      "Workspace for the Orchestrator",
      "Workspace for the Studio web app",
      "Credentials folder",
      "Credentials for openrouter",
      "Credentials for opencode-go",
    ])
      expect(lineOf(checks, subject)).toBeDefined();
    expect(lineOf(checks, "Credentials for opencode-go")).toContain(
      `${credentials}/go-key holds a key`,
    );
    expect(m.processes.captured).toContainEqual([
      "bun",
      `${repository}/apps/studio-web/src/main.ts`,
      "validate",
      "--workspace",
      workspace,
      "--studio",
      "http://127.0.0.1:4310",
    ]);
  });

  test("no line ever holds a credentials file's content", async () => {
    const m = machine();
    m.files.written.set(`${credentials}/go-key`, "   \n");
    m.docker.state.answers = false;
    await m.run();
    expect(m.printed.join("\n")).not.toContain(secret);
    expect(lineOf(m.printed, "Credentials for opencode-go")).toContain(
      "is empty",
    );
  });

  test("Docker missing or silent is a problem with its fix, and the image cannot be checked", async () => {
    const missing = machine();
    missing.docker.state.installed = false;
    expect(await missing.run()).toBe(1);
    expect(lineOf(missing.printed, "Docker")).toBe(
      "problem  Docker: the docker command is not installed. Fix: install Docker Engine on Linux, or Docker Desktop or Colima on macOS, then rerun quatilo doctor",
    );
    expect(lineOf(missing.printed, "Session image")).toContain(
      "cannot be checked while Docker is unavailable",
    );
    const silent = machine({ pull: true });
    silent.docker.state.answers = false;
    expect(await silent.run()).toBe(1);
    expect(lineOf(silent.printed, "Docker")).toContain(
      "problem  Docker: the Docker daemon does not answer. Fix: start Docker",
    );
    expect(silent.docker.state.pulled).toEqual([]);
  });

  test("a missing image is a problem; --pull downloads exactly the pinned one", async () => {
    const missing = machine();
    missing.docker.state.images.delete(image);
    expect(await missing.run()).toBe(1);
    expect(lineOf(missing.printed, "Session image")).toContain(
      "Fix: run quatilo doctor --pull to download it",
    );
    expect(missing.docker.state.pulled).toEqual([]);

    const pulled = machine({ pull: true });
    pulled.docker.state.images.delete(image);
    expect(await pulled.run()).toBe(0);
    expect(pulled.docker.state.pulled).toEqual([image]);
    expect(lineOf(pulled.printed, "Session image")).toBe(
      `ok       Session image: ${image} was downloaded`,
    );

    const failed = machine({ pull: true });
    failed.docker.state.images.delete(image);
    failed.docker.state.registry.delete(image);
    expect(await failed.run()).toBe(1);
    expect(lineOf(failed.printed, "Session image")).toContain(
      "could not be downloaded",
    );

    const present = machine({ pull: true });
    expect(await present.run()).toBe(0);
    expect(present.docker.state.pulled).toEqual([]);
  });

  test("a busy port is a problem unless the installation's state records it", async () => {
    const busy = machine();
    busy.processes.busyPorts.add(4310);
    expect(await busy.run()).toBe(1);
    expect(lineOf(busy.printed, "Port 4310")).toBe(
      "problem  Port 4310: the Studio port is in use on 127.0.0.1. Fix: stop the program listening on 4310, or choose another port with --port <n>",
    );

    const view: InstallationView = {
      kind: "installation",
      workspace,
      credentials,
      services: ["studio", "runner", "studio-web", "orchestrator"],
      ports: { studio: 5310, database: 5433, web: 5320 },
    };
    const installed = machine({ view, workspace: null, credentials: null });
    installed.processes.busyPorts.add(5310);
    installed.processes.busyPorts.add(5320);
    installed.processes.busyPorts.add(5433);
    for (const name of ["studio", "orchestrator", "studio-web"])
      installed.files.written.set(`/home/ana/.quatilo/current/${name}`, "");
    expect(await installed.run()).toBe(0);
    expect(lineOf(installed.printed, "Port 5310")).toContain(
      "in use by the installation in /home/ana/.quatilo",
    );
    installed.processes.busyPorts.delete(5320);
    installed.printed.length = 0;
    await installed.run();
    expect(lineOf(installed.printed, "Port 5320")).toBe(
      "ok       Port 5320: the Studio web app port is free on 0.0.0.0",
    );
    expect(lineOf(installed.printed, "Credentials for openrouter")).toContain(
      "holds a key",
    );
    expect(installed.processes.captured[0]?.[0]).toBe(
      "/home/ana/.quatilo/current/studio",
    );

    const other = machine({ view, port: 6000 });
    other.processes.busyPorts.add(6000);
    expect(await other.run()).toBe(1);
    expect(lineOf(other.printed, "Port 6000")).toContain("problem  Port 6000");

    const swapped = machine({ view, port: 5320 });
    swapped.processes.busyPorts.add(5320);
    expect(await swapped.run()).toBe(1);
    expect(swapped.printed).toContain(
      "problem  Port 5320: the Studio and Studio web app would both use it. Fix: give them different ports with --port and --web-port",
    );
    expect(swapped.printed).toContain(
      "problem  Port 5320: the Studio port is in use on 127.0.0.1. Fix: stop the program listening on 5320, or choose another port with --port <n>",
    );

    const shared = machine({ port: 4320 });
    expect(await shared.run()).toBe(1);
    expect(lineOf(shared.printed, "Port 4320")).toContain(
      "the Studio and Studio web app would both use it",
    );
  });

  test("an installation without the Studio web app is checked only for the services it records", async () => {
    const view: InstallationView = {
      kind: "installation",
      workspace,
      credentials,
      services: ["studio", "runner", "orchestrator"],
      ports: { studio: 4310, database: 55433, web: null },
    };
    const m = machine({ view, workspace: null, credentials: null });
    m.processes.busyPorts.add(4310);
    m.processes.busyPorts.add(4320);
    m.processes.captures.set("studio-web", { code: 2, error: "bad" });
    for (const name of ["studio", "orchestrator"])
      m.files.written.set(`/home/ana/.quatilo/current/${name}`, "");
    expect(await m.run()).toBe(0);
    expect(lineOf(m.printed, "Port 4320")).toBeUndefined();
    expect(
      lineOf(m.printed, "Workspace for the Studio web app"),
    ).toBeUndefined();
    expect(lineOf(m.printed, "Workspace validation")).toBeUndefined();
    expect(m.processes.captured.map((command) => command[0])).toEqual([
      "/home/ana/.quatilo/current/studio",
      "/home/ana/.quatilo/current/orchestrator",
    ]);
    expect(m.printed.at(-1)).toBe("0 problems, 0 warnings");
  });

  test("an unreadable installation is a problem", async () => {
    const m = machine({ view: { kind: "invalid" } });
    expect(await m.run()).toBe(1);
    expect(lineOf(m.printed, "Installation")).toContain(
      "cannot be read, or is not private",
    );
  });

  test("validator problems are printed; absent validators are a warning", async () => {
    const m = machine();
    m.processes.captures.set("orchestrator", {
      code: 2,
      error: "flows/idea.yaml: steps.0: bad\nmodels.yaml: missing\n",
    });
    expect(await m.run()).toBe(1);
    expect(lineOf(m.printed, "Workspace for the Orchestrator")).toBe(
      "problem  Workspace for the Orchestrator: flows/idea.yaml: steps.0: bad; models.yaml: missing. Fix: correct the files and properties named, then rerun quatilo doctor",
    );

    const lone = machine({ bundled: true });
    expect(await lone.run()).toBe(0);
    expect(lineOf(lone.printed, "Workspace validation")).toContain(
      "warning  Workspace validation: this quatilo has no Studio",
    );
    expect(lone.processes.captured).toEqual([]);
  });

  test("workspace files, credentials folder entries and missing keys are problems", async () => {
    const m = machine();
    m.files.written.delete(`${workspace}/catalog.yaml`);
    m.files.written.set(`${credentials}/.ENV.local`, "x");
    m.files.links.add(`${credentials}/away`);
    m.files.written.delete(`${credentials}/openrouter`);
    expect(await m.run()).toBe(1);
    expect(lineOf(m.printed, "Workspace")).toContain(
      "has no catalog.yaml. Fix: add catalog.yaml",
    );
    const folder = lineOf(m.printed, "Credentials folder");
    expect(folder).toContain(".ENV.local");
    expect(folder).toContain("away");
    expect(lineOf(m.printed, "Credentials for openrouter")).toBe(
      `problem  Credentials for openrouter: ${credentials}/openrouter is missing. Fix: write the openrouter API key to ${credentials}/openrouter`,
    );

    const gone = machine({ workspace: "/nowhere" });
    expect(await gone.run()).toBe(1);
    expect(lineOf(gone.printed, "Workspace")).toContain(
      "/nowhere is not a folder",
    );
    expect(lineOf(gone.printed, "Credentials")).toContain(
      "cannot tell which provider keys",
    );
  });

  test("linger on Linux and Docker at login on macOS are warnings with the exact fix", async () => {
    const linux = machine();
    linux.fakeMachine.state.lingering.clear();
    expect(await linux.run()).toBe(0);
    expect(lineOf(linux.printed, "Linger")).toBe(
      "warning  Linger: ana's services stop at logout and do not start at boot without a login. Fix: run loginctl enable-linger ana",
    );
    expect(lineOf(linux.printed, "Docker at login")).toBeUndefined();

    const mac = machine({ platform: "darwin" });
    await mac.run();
    expect(lineOf(mac.printed, "Docker at login")).toContain(
      "ok       Docker at login: Colima starts Docker",
    );
    mac.fakeMachine.state.atLogin = [];
    mac.printed.length = 0;
    expect(await mac.run()).toBe(0);
    expect(lineOf(mac.printed, "Docker at login")).toContain(
      "brew services start colima",
    );
    expect(lineOf(mac.printed, "Linger")).toBeUndefined();
  });

  test("free disk space below the limits warns, then fails", async () => {
    const m = machine();
    m.fakeMachine.state.free = 5 * 1024 ** 3;
    expect(await m.run()).toBe(0);
    expect(lineOf(m.printed, "Disk")).toContain("warning  Disk: 5.0 GiB free");
    m.fakeMachine.state.free = 1024 ** 3;
    expect(await m.run()).toBe(1);
    expect(line(diskCheck("/d", null))).toContain("cannot be read");
  });
});

describe("credential files", () => {
  test("an explicit mounted file wins; otherwise the provider's name", () => {
    expect(
      credentialFiles(models, {
        provider: {
          openrouter: {
            options: { apiKey: "{file:/run/secrets/ai-providers/or}" },
          },
          "opencode-go": { options: { apiKey: "{env:GO_KEY}" } },
        },
      }),
    ).toEqual([
      { provider: "openrouter", file: "or" },
      { provider: "opencode-go", file: "opencode-go" },
    ]);
    expect(
      credentialFiles(models, {
        provider: {
          openrouter: {
            options: { apiKey: "{file:/run/secrets/ai-providers/../x}" },
          },
          "opencode-go": {},
        },
      }),
    ).toEqual([
      { provider: "openrouter", file: null },
      { provider: "opencode-go", file: "opencode-go" },
    ]);
    expect(credentialFiles(null, opencode)).toHaveProperty("problems");
    expect(
      credentialFiles(models, { provider: { openrouter: {} } }),
    ).toHaveProperty("problems");
  });

  test("a name outside the credentials folder is a problem", async () => {
    const m = machine();
    m.files.written.set(`${workspace}/opencode.json`, {
      provider: {
        openrouter: {
          options: { apiKey: "{file:/run/secrets/ai-providers/../x}" },
        },
        "opencode-go": {},
      },
    });
    m.files.written.set(`${credentials}/opencode-go`, "k");
    expect(await m.run()).toBe(1);
    expect(lineOf(m.printed, "Credentials for openrouter")).toContain(
      "not a plain file name",
    );
  });
});

describe("the session image for install", () => {
  test("only a present or downloaded image lets install go on", async () => {
    const cases = [
      { set: () => {}, result: "present", pulls: 0 },
      {
        set: (d: ReturnType<typeof createFakeDocker>) =>
          d.state.images.delete(image),
        result: "pulled",
        pulls: 1,
      },
      {
        set: (d: ReturnType<typeof createFakeDocker>) => {
          d.state.images.delete(image);
          d.state.registry.delete(image);
        },
        result: "pull-failed",
        pulls: 1,
      },
      {
        set: (d: ReturnType<typeof createFakeDocker>) => {
          d.state.answers = false;
        },
        result: "docker-silent",
        pulls: 0,
      },
      {
        set: (d: ReturnType<typeof createFakeDocker>) => {
          d.state.installed = false;
        },
        result: "docker-missing",
        pulls: 0,
      },
    ] as const;
    for (const entry of cases) {
      const docker = createFakeDocker([image]);
      entry.set(docker);
      const reported: string[] = [];
      const result = await prepareSessionImage(
        { docker: docker.docker, report: (text) => reported.push(text) },
        image,
      );
      expect(result).toBe(entry.result);
      expect(docker.state.pulled).toHaveLength(entry.pulls);
      expect(reported).toHaveLength(entry.pulls);
      const refusal = installImageRefusal(image, result);
      expect(refusal === null).toBe(
        result === "present" || result === "pulled",
      );
    }
    expect(installImageRefusal(image, "pull-failed")).toContain(
      `docker pull ${image}`,
    );
  });
});

describe("doctor arguments", () => {
  test("ports stay null unless given, and --pull is a flag", () => {
    expect(parseCommand(["doctor"])).toEqual({
      command: "doctor",
      data: null,
      workspace: null,
      credentials: null,
      port: null,
      databasePort: null,
      webPort: null,
      webHost: null,
      pull: false,
    });
    expect(
      parseCommand([
        "doctor",
        "--pull",
        "--data",
        "d",
        "--workspace",
        "w",
        "--credentials",
        "c",
        "--port",
        "5000",
        "--web-host",
        "0.0.0.0",
      ]),
    ).toEqual({
      command: "doctor",
      data: "d",
      workspace: "w",
      credentials: "c",
      port: 5000,
      databasePort: null,
      webPort: null,
      webHost: "0.0.0.0",
      pull: true,
    });
  });

  test("refusals", () => {
    for (const argv of [
      ["doctor", "--workspace", "w"],
      ["doctor", "--credentials", "c"],
      ["doctor", "--pull", "--pull"],
      ["doctor", "--data", "--pull"],
      ["doctor", "--port", "0"],
      ["doctor", "--port", "5000", "--web-port", "5000"],
      ["doctor", "extra"],
      ["doctor", "--other", "x"],
    ])
      expect(isArgumentsRefused(parseCommand(argv))).toBe(true);
  });
});

// `quatilo up`, `quatilo user add` and `quatilo user password` on the fakes
// (spec 007 User Story 6, T031; spec 010).
import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { accountCommand } from "../src/app/accounts.ts";
import { up } from "../src/app/up.ts";
import {
  databaseUrl,
  postgresImage,
  sessionImage,
} from "../src/domain/state.ts";
import { createFakeDocker } from "../src/testing/docker.fake.ts";
import { createFakeFiles } from "../src/testing/files.fake.ts";
import { createFakeProcesses } from "../src/testing/processes.fake.ts";
import { createFakeRandomness } from "../src/testing/randomness.fake.ts";

function machine() {
  const docker = createFakeDocker([sessionImage, postgresImage]);
  const processes = createFakeProcesses();
  const files = createFakeFiles(
    ["/ws", "/creds"],
    ["/ws/.opencode/.gitignore", "/ws/catalog.yaml"],
  );
  const lines: string[] = [];
  let stop!: () => void;
  const stopRequested = new Promise<void>((r) => {
    stop = r;
  });
  const ports = {
    docker: docker.docker,
    processes: processes.processes,
    files: files.files,
    randomness: createFakeRandomness(),
    report: (l: string) => lines.push(l),
  };
  const input = {
    repository: "/repo",
    bundled: false,
    workspace: "/ws",
    credentials: "/creds",
    data: "/data",
    port: 4310,
    databasePort: 55433,
    webPort: 4320,
    webHost: "127.0.0.1",
    systemUser: "Ana",
    userAdd: "quatilo user add --data /data",
    stopRequested,
  };
  return { docker, processes, files, lines, stop, ports, input };
}

const settle = () => new Promise((r) => setTimeout(r, 10));

describe("quatilo up", () => {
  test("a compiled installation starts its bundled programs", async () => {
    const m = machine();
    const running = up(m.ports, { ...m.input, bundled: true });
    await settle();
    expect(m.processes.ran[0]?.command).toEqual([
      "/repo/db-prepare",
      "--coordinated",
    ]);
    expect(m.processes.started.map((child) => child.command[0])).toEqual([
      "/repo/studio",
      "/repo/runner",
      "/repo/studio-web",
      "/repo/orchestrator",
    ]);
    m.stop();
    expect(await running).toBe(0);
  });
  test("configures the Runner from App identifiers and key path without copying the key", async () => {
    const m = machine();
    m.files.written.set("/private/app.pem", "private-key");
    m.files.written.set(
      "/ws/.env",
      "QUATILO_GITHUB_APP_ID=123\nQUATILO_GITHUB_INSTALLATION_ID=456\nQUATILO_GITHUB_PRIVATE_KEY_FILE=/private/app.pem\n",
    );
    const running = up(m.ports, m.input);
    await settle();
    expect(m.files.written.get("/data/runner.json")).toMatchObject({
      code: {
        app: {
          appId: "123",
          installationId: "456",
          privateKeyFile: "/private/app.pem",
        },
        cacheFolder: "/data/code-cache",
      },
    });
    expect(m.files.written.has("/data/code-token")).toBe(false);
    const orchestrator = m.processes.started.find((p) =>
      p.command.some((arg) => arg.endsWith("apps/orchestrator/src/main.ts")),
    );
    expect(orchestrator?.command).toContain("/ws");
    expect(JSON.stringify(orchestrator?.env)).not.toContain("private-key");
    m.stop();
    expect(await running).toBe(0);
  });

  test("refuses an App key in the AI credentials mounted into sessions", async () => {
    const m = machine();
    m.files.written.set("/creds/app.pem", "private-key");
    m.files.written.set(
      "/ws/.env",
      "QUATILO_GITHUB_APP_ID=123\nQUATILO_GITHUB_INSTALLATION_ID=456\nQUATILO_GITHUB_PRIVATE_KEY_FILE=/creds/app.pem\n",
    );
    expect(await up(m.ports, m.input)).toBe(2);
    expect(m.processes.started).toEqual([]);
    expect(m.lines.join("\n")).not.toContain("private-key");
  });

  test("refuses an ambiguous App and token configuration", async () => {
    const m = machine();
    m.files.written.set(
      "/ws/.env",
      "QUATILO_GITHUB_TOKEN=secret\nQUATILO_GITHUB_APP_ID=123\nQUATILO_GITHUB_INSTALLATION_ID=456\nQUATILO_GITHUB_PRIVATE_KEY_FILE=/private/app.pem\n",
    );
    const running = up(m.ports, m.input);
    await settle();
    m.stop();
    expect(await running).toBe(2);
    expect(m.processes.started).toEqual([]);
    expect(m.lines.join("\n")).not.toContain("secret");
  });

  test("refuses an App when even an empty token is also configured", async () => {
    const m = machine();
    m.files.written.set(
      "/ws/.env",
      "QUATILO_GITHUB_TOKEN=\nQUATILO_GITHUB_APP_ID=123\nQUATILO_GITHUB_INSTALLATION_ID=456\nQUATILO_GITHUB_PRIVATE_KEY_FILE=/private/app.pem\n",
    );
    const running = up(m.ports, m.input);
    await settle();
    m.stop();
    expect(await running).toBe(2);
    expect(m.processes.started).toEqual([]);
  });

  test("refuses data inside the workspace before writing a token", async () => {
    const m = machine();
    m.files.written.set("/ws/.env", "QUATILO_GITHUB_TOKEN=private-token");
    expect(await up(m.ports, { ...m.input, data: "/ws/data" })).toBe(2);
    expect(m.files.written.has("/ws/data/code-token")).toBe(false);
    expect(m.processes.started).toEqual([]);
  });

  test("configures code with the workspace token in the private data folder", async () => {
    const m = machine();
    m.files.written.set(
      "/ws/.env",
      "# local\nQUATILO_GITHUB_TOKEN='private-token'\n",
    );
    m.files.written.set("/ws/orchestrator.yaml", {
      codeHost: { apiUrl: "http://127.0.0.1:34567" },
    });
    const running = up(m.ports, m.input);
    await settle();
    expect(m.files.written.get("/data/code-token")).toBe("private-token");
    expect(m.files.folders.has("/data/code-cache")).toBe(true);
    expect(m.files.written.get("/data/runner.json")).toMatchObject({
      code: {
        tokenFile: "/data/code-token",
        cacheFolder: "/data/code-cache",
        apiUrl: "http://127.0.0.1:34567",
      },
    });
    expect(m.lines.join("\n")).not.toContain("private-token");
    m.stop();
    expect(await running).toBe(0);
  });

  test("invalid Orchestrator options leave Studio and non-code sessions available", async () => {
    const m = machine();
    m.files.written.set("/ws/.env", "QUATILO_GITHUB_TOKEN=private-token");
    m.files.written.set("/ws/orchestrator.yaml", { codeHost: { apiUrl: 42 } });
    const running = up(m.ports, m.input);
    await settle();
    expect(m.processes.started).toHaveLength(4);
    expect(m.files.written.get("/data/runner.json")).not.toHaveProperty("code");
    expect(m.lines.join("\n")).toContain("code sessions are disabled");
    m.stop();
    expect(await running).toBe(0);
  });

  test("starts PostgreSQL, prepares the schema, starts Studio, the Runner and the Orchestrator as their users, and stops everything on request", async () => {
    const m = machine();
    const running = up(m.ports, m.input);
    await settle();
    const state = m.files.states.get("/data");
    const name = `quatilo-up-${state?.id}`;
    expect(m.docker.state.containers.has(name)).toBe(true);
    expect(m.files.written.get("/data/postgres-password")).toBe(
      state?.passwords.superuser ?? "missing",
    );
    expect(m.docker.state.passwordFiles.get(name)).toBe(
      "/data/postgres-password",
    );
    const superuser = state?.passwords.superuser ?? "missing";
    expect(
      [...m.processes.ran, ...m.processes.started].some(({ command }) =>
        command.some((arg) => arg.includes(superuser)),
      ),
    ).toBe(false);
    expect(m.processes.ran[0]?.command).toEqual([
      "bun",
      "/repo/scripts/db-prepare.ts",
      "--coordinated",
    ]);
    expect(m.processes.ran[0]?.env.DATABASE_URL).toStartWith(
      "postgresql://quatilo:",
    );
    expect(state?.passwords.dashboard ?? "").toMatch(/^[0-9a-f]{32,}$/);
    expect(m.processes.ran[0]?.env.QUATILO_DASHBOARD_PASSWORD).toBe(
      state?.passwords.dashboard ?? "missing",
    );
    const [studio, runner, web, orchestrator] = m.processes.started;
    expect(orchestrator?.command).toEqual([
      "bun",
      "/repo/apps/orchestrator/src/main.ts",
      "serve",
      "--workspace",
      m.input.workspace,
    ]);
    expect(orchestrator?.env.DATABASE_URL).toStartWith(
      "postgresql://quatilo_components:",
    );
    expect(web?.command).toEqual([
      "bun",
      "/repo/apps/studio-web/src/main.ts",
      "serve",
      "--studio",
      "http://127.0.0.1:4310",
      "--host",
      "127.0.0.1",
      "--port",
      "4320",
      "--workspace",
      m.input.workspace,
    ]);
    expect(web?.env).toEqual({});
    expect(m.lines).toContain("Studio web app: http://127.0.0.1:4320");
    expect(studio?.command.slice(1, 3)).toEqual([
      "/repo/apps/studio/src/main.ts",
      "serve",
    ]);
    expect(studio?.env.DATABASE_URL).toStartWith(
      "postgresql://quatilo_studio:",
    );
    expect(runner?.command.slice(1, 3)).toEqual([
      "/repo/apps/runner/src/main.ts",
      "serve",
    ]);
    expect(runner?.env.DATABASE_URL).toStartWith(
      "postgresql://quatilo_components:",
    );
    expect(m.files.written.get("/data/runner.json")).toEqual({
      name,
      image: sessionImage,
      runsFolder: "/data/runs",
      credentialsFolder: "/creds",
    });
    m.stop();
    expect(await running).toBe(0);
    expect(studio?.running()).toBe(false);
    expect(runner?.running()).toBe(false);
    expect(web?.running()).toBe(false);
    expect(orchestrator?.running()).toBe(false);
    expect(m.docker.state.containers.size).toBe(0);
    expect(m.docker.state.volumes.has(name)).toBe(true);
  });

  test("a second up keeps the data folder's id and passwords", async () => {
    const m = machine();
    const first = up(m.ports, m.input);
    await settle();
    const state = m.files.states.get("/data");
    m.stop();
    await first;
    const again = up(m.ports, { ...m.input, stopRequested: Promise.resolve() });
    expect(await again).toBe(0);
    expect(m.files.states.get("/data")).toEqual(state);
  });

  test("a data folder an earlier version made keeps no dashboard password, and its dashboard user is created unable to log in", async () => {
    const m = machine();
    const first = up(m.ports, m.input);
    await settle();
    const made = m.files.states.get("/data");
    m.stop();
    await first;
    if (!made) throw new Error("expected a state");
    const { dashboard: _, ...earlier } = made.passwords;
    m.files.states.set("/data", { ...made, passwords: earlier });
    const again = up(m.ports, { ...m.input, stopRequested: Promise.resolve() });
    expect(await again).toBe(0);
    const prepare = m.processes.ran.at(-1);
    expect(prepare?.command.at(-1)).toBe("--coordinated");
    expect(prepare?.env.QUATILO_DASHBOARD_PASSWORD).toBeUndefined();
    expect(m.files.states.get("/data")?.passwords).toEqual(earlier);
    expect(() =>
      databaseUrl({ ...made, passwords: earlier }, "dashboard"),
    ).toThrow("no password for quatilo_dashboard");
    expect(databaseUrl(made, "dashboard")).toStartWith(
      "postgresql://quatilo_dashboard:",
    );
  });

  test("when Studio stops on its own, up stops the rest and exits 1", async () => {
    const m = machine();
    const running = up(m.ports, m.input);
    await settle();
    m.processes.started[0]?.end(1);
    expect(await running).toBe(1);
    expect(m.processes.started[1]?.running()).toBe(false);
    expect(m.docker.state.containers.size).toBe(0);
  });

  test("when the web app stops on its own, up stops the rest and exits 1", async () => {
    const m = machine();
    const running = up(m.ports, m.input);
    await settle();
    m.processes.started[2]?.end(1);
    expect(await running).toBe(1);
    expect(m.processes.started[0]?.running()).toBe(false);
    expect(m.processes.started[1]?.running()).toBe(false);
    expect(m.lines.join("\n")).toContain(
      "the Studio web app stopped on its own",
    );
  });

  test("a wildcard web host prints as the loopback address", async () => {
    const m = machine();
    const running = up(m.ports, {
      ...m.input,
      webHost: "0.0.0.0",
      webPort: 4380,
    });
    await settle();
    expect(m.processes.started[2]?.command.slice(-6)).toEqual([
      "--host",
      "0.0.0.0",
      "--port",
      "4380",
      "--workspace",
      m.input.workspace,
    ]);
    expect(m.lines).toContain("Studio web app: http://127.0.0.1:4380");
    m.stop();
    expect(await running).toBe(0);
  });

  test("an IPv6 web host prints in brackets", async () => {
    const m = machine();
    const running = up(m.ports, { ...m.input, webHost: "::1" });
    await settle();
    expect(m.lines).toContain("Studio web app: http://[::1]:4320");
    m.stop();
    expect(await running).toBe(0);
  });

  test("a schema that cannot be prepared stops PostgreSQL and exits 1", async () => {
    const m = machine();
    m.processes.codes.set("db-prepare", 1);
    expect(await up(m.ports, m.input)).toBe(1);
    expect(m.processes.started).toEqual([]);
    expect(m.docker.state.containers.size).toBe(0);
  });

  test("a failure after PostgreSQL started still stops it", async () => {
    const m = machine();
    const files = {
      ...m.ports.files,
      makeFolder: async (path: string) => {
        if (path.endsWith("/runs")) throw new Error("runs is a file");
        return m.ports.files.makeFolder(path);
      },
    };
    await expect(up({ ...m.ports, files }, m.input)).rejects.toThrow(
      "runs is a file",
    );
    expect(m.docker.state.containers.size).toBe(0);
    expect(m.processes.started).toEqual([]);
  });

  const refusals: [string, (m: ReturnType<typeof machine>) => void, string][] =
    [
      [
        "a workspace that is not a folder",
        (m) => m.files.folders.delete("/ws"),
        "is not a folder",
      ],
      [
        "a workspace without .opencode/.gitignore",
        (m) => m.files.written.delete("/ws/.opencode/.gitignore"),
        ".gitignore",
      ],
      [
        "Docker not answering",
        (m) => (m.docker.state.answers = false),
        "Docker",
      ],
      [
        "the session image missing",
        (m) => m.docker.state.images.delete(sessionImage),
        "runner:image",
      ],
      [
        "Studio's port in use",
        (m) => m.processes.busyPorts.add(4310),
        "port 4310",
      ],
      [
        "the database port in use",
        (m) => m.processes.busyPorts.add(55433),
        "port 55433",
      ],
      [
        "the web app's port in use",
        (m) => m.processes.busyPorts.add(4320),
        "port 4320 is in use on 127.0.0.1",
      ],
    ];
  for (const [name, arrange, says] of refusals)
    test(`${name}: exit 2, nothing started`, async () => {
      const m = machine();
      arrange(m);
      expect(await up(m.ports, m.input)).toBe(2);
      expect(m.lines.join("\n")).toContain(says);
      expect(m.docker.state.containers.size).toBe(0);
      expect(m.processes.started).toEqual([]);
    });

  test("--no-studio-web starts everything but the web app and leaves its port alone", async () => {
    const m = machine();
    m.processes.busyPorts.add(4320);
    const running = up(m.ports, { ...m.input, studioWeb: false });
    await settle();
    expect(m.processes.started.map((child) => child.command[1])).toEqual([
      "/repo/apps/studio/src/main.ts",
      "/repo/apps/runner/src/main.ts",
      "/repo/apps/orchestrator/src/main.ts",
    ]);
    expect(m.lines).toContain("Studio web app: off");
    m.processes.started[2]?.end(1);
    expect(await running).toBe(1);
    expect(m.lines).toContain(
      "the Orchestrator stopped on its own; stopping the rest",
    );
  });

  test("an installation receives only the services that are on", async () => {
    for (const studioWeb of [true, false]) {
      const m = machine();
      let programs: string[] = [];
      expect(
        await up(
          {
            ...m.ports,
            async startManaged(services) {
              programs = services.map((service) => service.program);
              return true;
            },
          },
          { ...m.input, studioWeb },
        ),
      ).toBe(0);
      expect(programs).toEqual(
        studioWeb
          ? ["studio", "runner", "studio-web", "orchestrator"]
          : ["studio", "runner", "orchestrator"],
      );
    }
  });

  test("a container left by an earlier up: exit 2, nothing started", async () => {
    const m = machine();
    const first = up(m.ports, m.input);
    await settle();
    m.stop();
    await first;
    const name = `quatilo-up-${m.files.states.get("/data")?.id}`;
    m.docker.state.containers.add(name);
    expect(
      await up(m.ports, { ...m.input, stopRequested: Promise.resolve() }),
    ).toBe(2);
    expect(m.lines.join("\n")).toContain("already exists");
  });
});

describe("the first account", () => {
  const team = {
    version: 1,
    members: [
      { username: "bea", roles: ["product"] },
      { username: "ana", roles: ["engineering"] },
    ],
  };
  const withTeam = (code: number) => {
    const m = machine();
    m.files.folders.add("/ws/teams");
    m.files.written.set("/ws/teams/team.yaml", team);
    m.files.written.set("/ws/teams/notes.md", "not a team");
    const inputs: (string | null)[] = [];
    m.processes.inputCodes.set("apps/studio/src/main.ts", (text) => {
      inputs.push(text);
      return code;
    });
    return { ...m, inputs };
  };
  const shown = /Sign in as ([a-z]+) with the password ([0-9a-f]{32})$/;

  test("is created through Studio's user-add for the member the person is, shown once before services start", async () => {
    const m = withTeam(0);
    const running = up(m.ports, m.input);
    await settle();
    const add = m.processes.ran.find((r) => r.command.includes("user-add"));
    expect(add?.command).toEqual([
      "bun",
      "/repo/apps/studio/src/main.ts",
      "user-add",
      "ana",
      "--workspace",
      "/ws",
      "--first",
    ]);
    expect(m.processes.ran.indexOf(add as never)).toBe(1);
    expect(add?.env.DATABASE_URL).toContain("quatilo_studio:");
    const line = m.lines.findIndex((l) => shown.test(l));
    const password = m.lines[line]?.match(shown)?.[2] as string;
    expect(m.inputs).toEqual([`${password}\n`]);
    expect(m.lines.filter((l) => l.includes(password))).toHaveLength(1);
    expect(line).toBeLessThan(
      m.lines.findIndex((l) => l.startsWith("Studio: http")),
    );
    const everything = JSON.stringify([
      [...m.files.written.values()],
      [...m.files.states.values()],
      m.processes.started.map((p) => [p.command, p.env]),
      m.processes.ran.map((r) => [r.command, r.env]),
    ]);
    expect(everything).not.toContain(password);
    m.stop();
    expect(await running).toBe(0);
  });

  test("the first member gets it when the person is not in the team", async () => {
    const m = withTeam(0);
    const running = up(m.ports, { ...m.input, systemUser: "zed" });
    await settle();
    expect(m.lines.find((l) => shown.test(l))?.match(shown)?.[1]).toBe("bea");
    m.stop();
    await running;
  });

  test("says nothing when Studio already has an account", async () => {
    const m = withTeam(3);
    const running = up(m.ports, m.input);
    await settle();
    expect(m.inputs).toHaveLength(1);
    expect(m.lines.join("\n")).not.toMatch(/Sign in|account/);
    m.stop();
    expect(await running).toBe(0);
  });

  test("a failed creation says how to create it and the services still start", async () => {
    const m = withTeam(2);
    const running = up(m.ports, m.input);
    await settle();
    expect(m.lines).toContain(
      "Studio refused a first account for ana, as it says above; if no account exists yet, create one with quatilo user add --data /data <username>",
    );
    expect(m.lines.join("\n")).not.toContain("Sign in");
    expect(m.processes.started).toHaveLength(4);
    m.stop();
    expect(await running).toBe(0);
  });

  test("no member: no account, and the person is told why", async () => {
    const m = machine();
    const running = up(m.ports, m.input);
    await settle();
    expect(m.processes.ran.some((r) => r.command.includes("user-add"))).toBe(
      false,
    );
    expect(m.lines).toContain(
      "No account was created: the workspace's teams list no member. List one, then run quatilo user add --data /data <username>",
    );
    m.stop();
    await running;
  });

  test.each([
    ["the teams folder", "entries"],
    ["a team file", "readYaml"],
  ] as const)(
    "%s that cannot be read: no account, the reason, and Quatilo still starts and stops cleanly",
    async (_what, failing) => {
      const m = withTeam(0);
      const files = {
        ...m.ports.files,
        [failing]: async () => {
          throw new Error("EACCES");
        },
      };
      const running = up({ ...m.ports, files }, m.input);
      await settle();
      expect(m.lines).toContain(
        "No account was created: the workspace's teams cannot be read. Fix them, then run quatilo user add --data /data <username>",
      );
      expect(m.inputs).toEqual([]);
      expect(m.processes.started).toHaveLength(4);
      m.stop();
      expect(await running).toBe(0);
      expect(m.docker.state.containers.size).toBe(0);
      expect(m.docker.state.volumes.size).toBe(1);
    },
  );

  test("an installation shows it before its services start, even when they then fail", async () => {
    const m = withTeam(0);
    let shownBeforeStart = false;
    const result = await up(
      {
        ...m.ports,
        startManaged: async () => {
          shownBeforeStart = m.lines.some((l) => shown.test(l));
          return false;
        },
      },
      { ...m.input, bundled: true },
    );
    expect(result).toBe(1);
    expect(shownBeforeStart).toBe(true);
    expect(
      m.processes.ran.find((r) => r.command.includes("user-add"))?.command[0],
    ).toBe("/repo/studio");
  });
});

describe("quatilo user add and user password", () => {
  test.each(["user-add", "user-password"] as const)(
    "runs Studio's %s with the data folder's database and workspace, passing standard input",
    async (command) => {
      const m = machine();
      const running = up(m.ports, m.input);
      await settle();
      m.stop();
      await running;
      expect(
        await accountCommand(
          {
            files: m.files.files,
            processes: m.processes.processes,
            report: () => {},
          },
          {
            repository: "/repo",
            bundled: false,
            data: "/data",
            command,
            username: "ana",
          },
        ),
      ).toBe(0);
      const ran = m.processes.ran.at(-1);
      expect(ran?.command).toEqual([
        "bun",
        "/repo/apps/studio/src/main.ts",
        command,
        "ana",
        "--workspace",
        "/ws",
      ]);
      expect(ran?.stdin).toBe("inherit");
      expect(ran?.env.DATABASE_URL).toStartWith("postgresql://quatilo_studio:");
    },
  );

  test.each(["user-add", "user-password"] as const)(
    "%s without a state from up: exit 2",
    async (command) => {
      const m = machine();
      expect(
        await accountCommand(
          {
            files: m.files.files,
            processes: m.processes.processes,
            report: () => {},
          },
          {
            repository: "/repo",
            bundled: false,
            data: "/data",
            command,
            username: "ana",
          },
        ),
      ).toBe(2);
    },
  );
});

test("the session image is the one bun run runner:image pulls", () => {
  const runner = JSON.parse(
    readFileSync(resolve(import.meta.dir, "../../runner/package.json"), "utf8"),
  );
  expect(runner.scripts["runner:image"]).toBe(`docker pull ${sessionImage}`);
});

// `quatilo init` on the fakes (specs/094-cli-init).
import { describe, expect, test } from "bun:test";
import { load } from "js-yaml";
import { init } from "../src/app/init.ts";
import {
  fallbackUsername,
  firstAccountMember,
  initFiles,
  parseTemplate,
  type Template,
  usernameOf,
} from "../src/domain/init.ts";
import { simulatedNotice } from "../src/domain/simulators.ts";
import { createFakeFiles } from "../src/testing/files.fake.ts";

const template: Template = {
  files: [
    { path: "catalog.yaml", content: "version: 1\n" },
    { path: "flows/idea.yaml", content: "id: idea\n" },
    { path: "plugins/plugins.yaml", content: "plugins: []\n" },
    { path: "teams/team.yaml", content: "members: [example]\n" },
    { path: "teams/more.yaml", content: "members: [example]\n" },
    { path: "studio-navigation.json", content: "{}\n" },
  ],
  roles: ["product", "engineering"],
  providers: ["openrouter", "opencode-go"],
};

describe("the username of the person running init", () => {
  test.each([
    ["ana", "ana"],
    ["Ana.Lima", "ana.lima"],
    ["Ana Lima", "ana-lima"],
    ["_svc user", "svc-user"],
    ["-.-ana", "ana"],
    ["joão", "jo-o"],
    ["DOMAIN\\Bea", "domain-bea"],
    ["", fallbackUsername],
    ["___", fallbackUsername],
    ["çã", fallbackUsername],
    ["ção", "o"],
    [`a${"b".repeat(80)}`, `a${"b".repeat(63)}`],
  ])("%p gives %p", (system, username) => {
    expect(usernameOf(system)).toBe(username);
    expect(username).toMatch(/^[a-z0-9][a-z0-9._-]{0,63}$/);
  });
});

describe("quatilo init --demo", () => {
  const now = "2026-12-15T12:00:00.000Z";
  const plugin = {
    package: "@quatilo/deploy-plugin",
    capability: "deploy",
    version: 1,
    variables: ["DEPLOY_STATE_DIR"],
    code: "export default () => null;",
  };
  const withSimulators = { ...template, simulators: [plugin] };

  test("writes the standard files and the simulated plugin, settings and seeds", async () => {
    const folder = "/my demo";
    const { files, folders, written } = createFakeFiles();
    const lines: string[] = [];
    expect(
      await init(
        { files, report: (line) => lines.push(line) },
        { folder, template: withSimulators, systemUser: "ana", demo: { now } },
      ),
    ).toBe(0);
    for (const file of initFiles(template, "ana"))
      expect(written.get(`${folder}/${file.path}`)).toBe(file.content);
    const text = (path: string) =>
      String(written.get(`${folder}/${path}`) ?? "");
    expect(text("workspace/.env")).toContain(
      `DEPLOY_STATE_DIR="${folder}/demo-state/deploy"\n`,
    );
    expect(text("workspace/.env")).toContain(`ALERTS_TIME="${now}"\n`);
    for (const path of [
      "workspace/plugins/plugins.yaml",
      "workspace/.env",
      "demo-state/README.md",
      `workspace/node_modules/${plugin.package}/package.json`,
    ])
      expect(text(path)).toContain(simulatedNotice);
    expect(lines).toContain(simulatedNotice);
    expect(text("workspace/plugins/plugins.yaml")).toContain("plugins: []\n");
    expect(
      JSON.parse(text(`workspace/node_modules/${plugin.package}/package.json`)),
    ).toMatchObject({
      name: plugin.package,
      type: "module",
      quatilo: {
        capability: "deploy",
        version: 1,
        variables: plugin.variables,
        entry: "index.js",
      },
    });
    expect(text(`workspace/node_modules/${plugin.package}/index.js`)).toBe(
      plugin.code,
    );
    expect(JSON.parse(text("demo-state/flags/inventory.json"))).toEqual([
      { flag: "checkout", environment: "test" },
    ]);
    expect(JSON.parse(text("demo-state/metrics.json"))).toEqual({
      now,
      resources: ["orders", "errors", "api-errors"].map((metric) => ({
        metric,
        service: "api",
        environment: "test",
      })),
      observations: [],
    });
    for (const subfolder of ["deploy", "flags", "experiments", "alerts"])
      expect(folders.has(`${folder}/demo-state/${subfolder}`)).toBe(true);
  });

  test.each(["workspace", "credentials", "demo-state"])(
    "refuses a non-empty %s before writing",
    async (name) => {
      const folder = "/start";
      const existing = `${folder}/${name}/existing`;
      const { files, written } = createFakeFiles(
        [folder, `${folder}/${name}`],
        [existing],
      );
      expect(
        await init(
          { files, report: () => {} },
          {
            folder,
            template: withSimulators,
            systemUser: "ana",
            demo: { now },
          },
        ),
      ).toBe(2);
      expect([...written.keys()]).toEqual([existing]);
    },
  );

  test.each(['"', "$", "\\", "\r", "\n"])(
    "refuses an .env path containing %j before writing",
    async (character) => {
      const { files, written } = createFakeFiles();
      expect(
        await init(
          { files, report: () => {} },
          {
            folder: `/a${character}b`,
            template: withSimulators,
            systemUser: "ana",
            demo: { now },
          },
        ),
      ).toBe(2);
      expect(written.size).toBe(0);
    },
  );

  test("refuses a template without built simulators before writing", async () => {
    const { files, written } = createFakeFiles();
    expect(
      await init(
        { files, report: () => {} },
        { folder: "/start", template, systemUser: "ana", demo: { now } },
      ),
    ).toBe(2);
    expect(written.size).toBe(0);
  });

  test("does not overwrite a simulator file that appeared during init", async () => {
    const { files, written } = createFakeFiles();
    const script = `/start/workspace/node_modules/${plugin.package}/index.js`;
    const guarded = {
      ...files,
      async createFile(path: string, content: string) {
        if (path === script) written.set(script, "existing");
        return files.createFile(path, content);
      },
    };
    expect(
      await init(
        { files: guarded, report: () => {} },
        {
          folder: "/start",
          template: withSimulators,
          systemUser: "ana",
          demo: { now },
        },
      ),
    ).toBe(1);
    expect(written.get(script)).toBe("existing");
    expect(written.has("/start/workspace/plugins/plugins.yaml")).toBe(false);
  });

  test("reads the built simulators carried in the template; refuses unsafe package names", () => {
    expect(parseTemplate(withSimulators)).toEqual(withSimulators);
    expect(
      parseTemplate({
        ...template,
        simulators: [{ ...plugin, package: "../deploy" }],
      }),
    ).toBeNull();
  });
});

describe("the files init writes", () => {
  const written = initFiles(template, "ana");
  const byPath = new Map(written.map((f) => [f.path, f.content]));

  test("the workspace without the plugin registry, with one team of the person", () => {
    expect(written.map((f) => f.path)).toEqual([
      "workspace/catalog.yaml",
      "workspace/flows/idea.yaml",
      "workspace/studio-navigation.json",
      "workspace/teams/team.yaml",
      "credentials/README.md",
    ]);
    expect(byPath.get("workspace/teams/team.yaml")).toContain(
      [
        "version: 1",
        "members:",
        "  - email: ana@localhost",
        '    name: "ana"',
        '    username: "ana"',
        "    roles: [engineering, product]",
      ].join("\n"),
    );
  });

  test.each(["true", "null", "1000", "1e3", "no", "0x1f", "ana"])(
    "the username %p stays a string in the team",
    (system) => {
      const username = usernameOf(system);
      const team = initFiles(template, username).find(
        (f) => f.path === "workspace/teams/team.yaml",
      );
      const parsed = load(team?.content ?? "") as {
        members: { username: unknown; name: unknown; roles: unknown }[];
      };
      expect(parsed.members[0]?.username).toBe(username);
      expect(parsed.members[0]?.name).toBe(username);
      expect(parsed.members[0]?.roles).toEqual(["engineering", "product"]);
      expect(firstAccountMember([parsed], system)).toBe(username);
    },
  );

  test("the credentials README names each provider file the default models need", () => {
    const readme = byPath.get("credentials/README.md") ?? "";
    expect(readme).toContain("- `openrouter`\n- `opencode-go`");
    expect(readme).toContain("any other provider");
  });

  test("a template whose paths leave the workspace is refused", () => {
    for (const path of ["../x", "/etc/x", "a/../../x", "a//b", "./a"])
      expect(
        parseTemplate({ ...template, files: [{ path, content: "" }] }),
      ).toBeNull();
    expect(parseTemplate({ ...template, roles: [] })).toBeNull();
    expect(parseTemplate(template)).toEqual(template);
  });
});

describe("the member a first account is for", () => {
  const teams = [
    { members: [{ username: "ana" }, { username: "bea" }] },
    { members: [{ username: "caio" }] },
  ];
  test("the member the system user is, otherwise the first of the first file", () => {
    expect(firstAccountMember(teams, "Caio")).toBe("caio");
    expect(firstAccountMember(teams, "bea")).toBe("bea");
    expect(firstAccountMember(teams, "someone")).toBe("ana");
    expect(firstAccountMember([null, ...teams.slice(1)], "x")).toBe("caio");
  });
  test("none when no team lists anyone", () => {
    expect(firstAccountMember([], "ana")).toBeNull();
    expect(firstAccountMember([{ members: [] }, "invalid"], "ana")).toBeNull();
  });
});

describe("quatilo init", () => {
  const setup = (folders: string[] = [], files: string[] = []) => {
    const disk = createFakeFiles(folders, files);
    const lines: string[] = [];
    const run = () =>
      init(
        { files: disk.files, report: (line) => lines.push(line) },
        { folder: "/start", template, systemUser: "Ana" },
      );
    return { disk, lines, run };
  };

  test("creates both folders, the credentials private, and every file", async () => {
    const m = setup();
    expect(await m.run()).toBe(0);
    expect(m.disk.privateFolders).toEqual(["/start/credentials"]);
    expect(m.disk.folders.has("/start/workspace")).toBe(true);
    for (const file of initFiles(template, "ana"))
      expect(m.disk.written.get(`/start/${file.path}`)).toBe(file.content);
    expect(m.disk.written.has("/start/workspace/plugins/plugins.yaml")).toBe(
      false,
    );
    expect(m.lines.join("\n")).toContain("quatilo up in /start");
  });

  test("uses empty existing folders and makes the credentials private", async () => {
    const m = setup(["/start", "/start/workspace", "/start/credentials"]);
    expect(await m.run()).toBe(0);
    expect(m.disk.privateFolders).toEqual(["/start/credentials"]);
  });

  test.each([
    ["/start/workspace/notes.md", "/start/workspace is not empty"],
    ["/start/credentials/openrouter", "/start/credentials is not empty"],
  ])("refuses a folder holding %p and writes nothing", async (file, line) => {
    const m = setup(
      ["/start", "/start/workspace", "/start/credentials"],
      [file],
    );
    expect(await m.run()).toBe(2);
    expect(m.lines[0]).toStartWith(line);
    expect([...m.disk.written.keys()]).toEqual([file]);
    expect(m.disk.privateFolders).toEqual([]);
  });

  test("refuses a path that is a file, naming both problems", async () => {
    const m = setup(
      ["/start", "/start/credentials"],
      ["/start/workspace", "/start/credentials/x"],
    );
    expect(await m.run()).toBe(2);
    expect(m.lines).toEqual([
      "/start/workspace exists and is not a folder",
      "/start/credentials is not empty; init never adds to it",
    ]);
  });

  test("refuses a folder that is a file", async () => {
    const m = setup([], ["/start"]);
    expect(await m.run()).toBe(2);
    expect(m.lines).toEqual(["/start exists and is not a folder"]);
    expect([...m.disk.written.keys()]).toEqual(["/start"]);
  });

  test("stops at a file that appears while it runs and never replaces it", async () => {
    const m = setup();
    const createFile = m.disk.files.createFile;
    const disk = {
      ...m.disk.files,
      async createFile(path: string, content: string) {
        if (path.endsWith("flows/idea.yaml"))
          m.disk.written.set(path, "theirs");
        return createFile(path, content);
      },
    };
    const lines: string[] = [];
    expect(
      await init(
        { files: disk, report: (line) => lines.push(line) },
        { folder: "/start", template, systemUser: "ana" },
      ),
    ).toBe(1);
    expect(m.disk.written.get("/start/workspace/flows/idea.yaml")).toBe(
      "theirs",
    );
    expect(lines).toEqual([
      "/start/workspace/flows/idea.yaml appeared while init ran; init stopped there and left what it wrote",
    ]);
    expect(m.disk.written.has("/start/credentials/README.md")).toBe(false);
  });
});

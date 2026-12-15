import { expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createDefinitionVerifier,
  serviceDefinitionPaths,
} from "../../src/adapters/service-definitions";

const installation = "/private/installation";
const executable = `${installation}/current/runner`;
const control = "/private/data/runner.socket";
const workspace = "/private/workspace";
const config = "/private/runner.json";
const arguments_ = `serve --workspace ${workspace} --config ${config} --control ${control}`;

test("systemd definitions must target the version pointer and local Runner control", async () => {
  const verify = (execStart: string, triggers = "") =>
    createDefinitionVerifier({
      manager: "systemd",
      installation,
      components: [{ unit: { name: "runner.service" }, program: "runner" }],
      workspace,
      runnerConfig: config,
      runnerControl: control,
      command: async () => ({
        code: 0,
        output: `ExecStart={ path=${execStart.split(" ")[0]} ; argv[]=${execStart} ; ignore_errors=no ; }\nTriggeredBy=${triggers}\n`,
      }),
    })();
  expect(await verify(`${executable} ${arguments_}`)).toBe(true);
  expect(
    await verify(
      `${installation}/current/quatilo ${arguments_.replace("serve ", "serve runner ")}`,
    ),
  ).toBe(true);
  expect(
    await verify(
      `${installation}/current/quatilo ${arguments_.replace("serve ", "serve studio ")}`,
    ),
  ).toBe(false);
  expect(await verify(`/source/runner ${arguments_}`)).toBe(false);
  expect(
    await verify(
      `${executable} ${arguments_.replace(control, "/other/socket")}`,
    ),
  ).toBe(false);
  expect(
    await verify(
      `${executable} ${arguments_.replace(workspace, "/other/workspace")}`,
    ),
  ).toBe(false);
  expect(
    await verify(
      `${executable} ${arguments_.replace(config, "/other/config")}`,
    ),
  ).toBe(false);
  expect(
    await verify(`${executable} ${arguments_} --workspace ${workspace}`),
  ).toBe(false);
  expect(await verify(`${executable} ${arguments_}`, "runner.timer")).toBe(
    false,
  );
  expect(await verify(`${executable} ${arguments_} --control ${control}`)).toBe(
    false,
  );
});

test("launchd definitions reject wrong labels, executables and automatic activation", async () => {
  const verify = (plist: unknown) =>
    createDefinitionVerifier({
      manager: "launchd",
      installation,
      components: [
        {
          unit: {
            name: "dev.quatilo.runner",
            definition: "/private/runner.plist",
          },
          program: "runner",
        },
      ],
      workspace,
      runnerConfig: config,
      runnerControl: control,
      command: async () => ({ code: 0, output: JSON.stringify(plist) }),
    })();
  const plist = {
    Label: "dev.quatilo.runner",
    ProgramArguments: [
      executable,
      "serve",
      "--workspace",
      workspace,
      "--config",
      config,
      "--control",
      control,
    ],
    KeepAlive: true,
  };
  expect(await verify(plist)).toBe(true);
  expect(
    await verify({
      ...plist,
      ProgramArguments: [
        `${installation}/current/quatilo`,
        "serve",
        "runner",
        ...plist.ProgramArguments.slice(2),
      ],
    }),
  ).toBe(true);
  expect(await verify({ ...plist, Label: "dev.other" })).toBe(false);
  expect(await verify({ ...plist, Program: "/source/runner" })).toBe(false);
  expect(await verify({ ...plist, StartInterval: 10 })).toBe(false);
});

test("web definitions must use the workspace and Studio URL validated by the candidate", async () => {
  const web = `${installation}/current/studio-web`;
  const studioUrl = "http://127.0.0.1:4310";
  const verify = (args: string[]) =>
    createDefinitionVerifier({
      manager: "launchd",
      installation,
      workspace,
      studioUrl,
      components: [
        {
          unit: { name: "dev.quatilo.web", definition: "/private/web.plist" },
          program: "studio-web",
        },
      ],
      command: async () => ({
        code: 0,
        output: JSON.stringify({
          Label: "dev.quatilo.web",
          ProgramArguments: args,
        }),
      }),
    })();
  const args = [web, "serve", "--workspace", workspace, "--studio", studioUrl];
  expect(await verify(args)).toBe(true);
  expect(
    await verify([
      web,
      "serve",
      "--workspace",
      workspace,
      "--studio",
      "http://localhost:9999",
    ]),
  ).toBe(false);
  expect(await verify([web, "serve", "--studio", studioUrl])).toBe(false);
});

test("systemd fragment and drop-in paths must be complete and safe to snapshot", async () => {
  const paths = await serviceDefinitionPaths({
    manager: "systemd",
    components: [{ unit: { name: "runner.service" }, program: "runner" }],
    command: async () => ({
      code: 0,
      output:
        "FragmentPath=/home/user/runner.service\nDropInPaths=/home/user/runner.d/override.conf\n",
    }),
  });
  expect(paths).toEqual([
    "/home/user/runner.d/override.conf",
    "/home/user/runner.service",
  ]);
  expect(
    await serviceDefinitionPaths({
      manager: "systemd",
      components: [{ unit: { name: "runner.service" }, program: "runner" }],
      command: async () => ({
        code: 0,
        output: "FragmentPath=/dev/null\nDropInPaths=\n",
      }),
    }),
  ).toBeNull();
  expect(
    await serviceDefinitionPaths({
      manager: "systemd",
      components: [{ unit: { name: "runner.service" }, program: "runner" }],
      command: async () => ({
        code: 0,
        output:
          "FragmentPath=/run/user/501/systemd/transient/runner.service\nDropInPaths=\n",
      }),
    }),
  ).toBeNull();
});

test.skipIf(process.platform !== "darwin")(
  "reads an actual launchd plist without loading it",
  async () => {
    const folder = await mkdtemp(join(tmpdir(), "quatilo-plist-"));
    try {
      const path = join(folder, "runner.plist");
      await writeFile(
        path,
        `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>Label</key><string>dev.quatilo.runner</string>
<key>ProgramArguments</key><array><string>${executable}</string><string>serve</string><string>--workspace</string><string>${workspace}</string><string>--config</string><string>${config}</string><string>--control</string><string>${control}</string></array>
</dict></plist>`,
      );
      const verify = createDefinitionVerifier({
        manager: "launchd",
        installation,
        components: [
          {
            unit: { name: "dev.quatilo.runner", definition: path },
            program: "runner",
          },
        ],
        workspace,
        runnerConfig: config,
        runnerControl: control,
      });
      expect(await verify()).toBe(true);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  },
);

test("removing a unit's definition touches only the installation's own path", async () => {
  const home = await mkdtemp(join(tmpdir(), "quatilo-home-"));
  try {
    const agents = join(home, "Library/LaunchAgents");
    await mkdir(agents, { recursive: true });
    const script = join(home, "remove.ts");
    await writeFile(
      script,
      `import { definitionPath, removeServiceDefinition, serviceEntry } from ${JSON.stringify(join(import.meta.dir, "../../src/adapters/register-services.ts"))};
const settings = { version: 1, repository: "example/quatilo", workspace: "/workspace", credentials: "/credentials", manager: "launchd", domain: "gui/501", services: [], runnerConfig: "/data/runner.json", runnerControl: "/data/control", healthUrls: [], extraPaths: [] };
const entry = serviceEntry("launchd", "a", "studio-web");
const steps = [JSON.stringify(entry), definitionPath("launchd", entry.unit)];
steps.push(String(await removeServiceDefinition(settings, { ...entry, definition: process.argv[2] })));
steps.push(String(await Bun.file(entry.definition).exists()));
steps.push(String(await removeServiceDefinition(settings, entry)));
steps.push(String(await Bun.file(entry.definition).exists()));
steps.push(String(await removeServiceDefinition(settings, entry)));
await (await import("node:fs/promises")).mkdir(entry.definition);
steps.push(String(await removeServiceDefinition(settings, entry)));
console.log(JSON.stringify(steps));
`,
    );
    const definition = join(agents, "quatilo-a-studio-web.plist");
    await writeFile(definition, "definition");
    const elsewhere = join(home, "elsewhere.plist");
    await writeFile(elsewhere, "keep");
    const child = Bun.spawn(["bun", script, elsewhere], {
      env: { PATH: process.env.PATH ?? "", HOME: home },
      stdout: "pipe",
      stderr: "inherit",
    });
    const output = await new Response(child.stdout).text();
    expect(await child.exited).toBe(0);
    const [entry, path, ...results] = JSON.parse(output) as string[];
    expect(JSON.parse(entry ?? "")).toEqual({
      program: "studio-web",
      unit: "quatilo-a-studio-web",
      definition,
    });
    expect(path).toBe(definition);
    expect(results).toEqual([
      "false",
      "true",
      "true",
      "false",
      "true",
      "false",
    ]);
    expect(await Bun.file(elsewhere).text()).toBe("keep");
  } finally {
    await rm(home, { recursive: true, force: true });
  }
});

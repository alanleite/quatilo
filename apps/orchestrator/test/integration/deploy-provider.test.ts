import { cp, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { createCapabilityPlugins } from "../../src/adapters/capability-plugins.ts";

const folders: string[] = [];
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

for (const provider of ["deploy-plugin", "deploy-mock"]) {
  test(`installed deploy provider reconciles effects: ${provider}`, async () => {
    const folder = await mkdtemp(join(tmpdir(), "quatilo-deploy-host-"));
    folders.push(folder);
    const scope = join(folder, "node_modules", "@quatilo");
    await mkdir(join(folder, "plugins"), { recursive: true });
    await mkdir(scope, { recursive: true });
    await cp(
      join(process.cwd(), "packages/deploy-plugin"),
      join(scope, "deploy-plugin"),
      { recursive: true },
    );
    if (provider === "deploy-mock")
      await cp(
        join(process.cwd(), "packages/deploy-mock"),
        join(scope, "deploy-mock"),
        { recursive: true },
      );
    await writeFile(
      join(folder, "plugins", "plugins.yaml"),
      `version: 1\nplugins:\n  - capability: deploy\n    package: "@quatilo/${provider}"\n    version: 1\n    variables: [DEPLOY_STATE_DIR]\n    timeoutMs: 2000\n`,
    );
    const host = await createCapabilityPlugins(folder, {
      DEPLOY_STATE_DIR: join(folder, "state"),
    });
    const target = {
      service: "shop",
      environment: "stage",
      version: "v1",
      operationId: "op1",
    };
    const invoke = (operation: string, data = target) =>
      host.invoke({
        capability: "deploy",
        operation,
        data,
        now: new Date().toISOString(),
        maxAgeMs: 60000,
      });
    expect(await invoke("deploy")).toMatchObject({ kind: "ok" });
    expect((await invoke("observe")).kind).toBe("ok");
    expect(await invoke("deploy", { ...target, version: "v2" })).toMatchObject({
      kind: "hold",
      effectMayHaveHappened: true,
    });
    expect((await invoke("observe", { ...target, version: "v2" })).kind).toBe(
      "hold",
    );
    expect(
      (await invoke("observe", { ...target, operationId: "absent" })).kind,
    ).toBe("hold");
    const rollback = { ...target, version: "v0", operationId: "rollback" };
    expect((await invoke("rollback", rollback)).kind).toBe("ok");
    expect((await invoke("observe", rollback)).kind).toBe("ok");
  });
}

test("an absent deploy provider or incompatible deploy version refuses startup", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-deploy-host-"));
  folders.push(folder);
  const scope = join(folder, "node_modules", "@quatilo");
  const plugin = join(scope, "deploy-plugin");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(scope, { recursive: true });
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    'version: 1\nplugins:\n  - capability: deploy\n    package: "@quatilo/deploy-plugin"\n    version: 1\n    variables: [DEPLOY_STATE_DIR]\n    timeoutMs: 2000\n',
  );
  await expect(
    createCapabilityPlugins(folder, {
      DEPLOY_STATE_DIR: join(folder, "state"),
    }),
  ).rejects.toThrow();
  await mkdir(plugin);
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      quatilo: {
        capability: "deploy",
        version: 2,
        variables: ["DEPLOY_STATE_DIR"],
        entry: "src/main.ts",
      },
    }),
  );
  await expect(
    createCapabilityPlugins(folder, {
      DEPLOY_STATE_DIR: join(folder, "state"),
    }),
  ).rejects.toThrow();
});

test("deploy provider failure is held after dispatch", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-deploy-host-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "failed-deploy");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: deploy\n    package: failed-deploy\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "deploy",
        version: 1,
        variables: [],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    'export default request => { if (request.operation === "manifest") return {...request, data: null}; throw new Error("failure"); };',
  );
  const host = await createCapabilityPlugins(folder, {});
  expect(
    await host.invoke({
      capability: "deploy",
      operation: "deploy",
      data: {
        service: "shop",
        environment: "stage",
        version: "v1",
        operationId: "one",
      },
      now: new Date().toISOString(),
      maxAgeMs: 1000,
    }),
  ).toMatchObject({
    kind: "hold",
    reason: "failed",
    effectMayHaveHappened: true,
  });
});

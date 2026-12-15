import {
  cp,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, test } from "bun:test";
import { createCapabilityPlugins } from "../../src/adapters/capability-plugins";

const folders: string[] = [];
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

for (const provider of [
  "orchestrator-plugin-flags",
  "orchestrator-plugin-flags-mock",
] as const) {
  test(`${provider} survives separate host invocations`, async () => {
    const workspace = await mkdtemp(join(tmpdir(), "quatilo-flags-host-"));
    folders.push(workspace);
    const state = await mkdtemp(join(tmpdir(), "quatilo-flags-state-"));
    folders.push(state);
    const modules = join(workspace, "node_modules", "@quatilo");
    await mkdir(modules, { recursive: true });
    await mkdir(join(workspace, "plugins"));
    await cp(
      join(process.cwd(), "packages", provider),
      join(modules, provider),
      { recursive: true },
    );
    await symlink(
      join(process.cwd(), "packages/contracts"),
      join(modules, "contracts"),
    );
    const variable = provider.endsWith("-mock")
      ? "QUATILO_FLAGS_MOCK_STATE"
      : "QUATILO_FLAGS_STATE";
    const packageFolder = join(modules, provider);
    const manifest = JSON.parse(
      await readFile(join(packageFolder, "package.json"), "utf8"),
    );
    manifest.quatilo.entry = "src/lost-answer.ts";
    await writeFile(
      join(packageFolder, "package.json"),
      JSON.stringify(manifest),
    );
    await writeFile(
      join(packageFolder, "src/lost-answer.ts"),
      `import plugin from "./main.ts";
      export default async request => {
        const answer = await plugin(request);
        if ((request.operation === "set" || request.operation === "setTarget") && request.data.flag === "lost")
          await new Promise(resolve => setTimeout(resolve, 10000));
        return answer;
      };`,
    );
    await writeFile(
      join(workspace, "plugins/plugins.yaml"),
      `version: 1\nplugins:\n  - capability: flags\n    package: "@quatilo/${provider}"\n    version: 1\n    variables: [${variable}]\n    timeoutMs: 2000\n`,
    );
    const host = await createCapabilityPlugins(workspace, {
      [variable]: state,
    });
    const base = {
      capability: "flags" as const,
      now: new Date().toISOString(),
      maxAgeMs: 60000,
    };
    const data = {
      flag: "checkout",
      environment: "stage",
      operationId: "one",
      percentage: 37.5,
    };
    expect((await host.invoke({ ...base, operation: "set", data })).kind).toBe(
      "ok",
    );
    const result = await host.invoke({
      ...base,
      operation: "observe",
      data: {
        flag: data.flag,
        environment: data.environment,
        operationId: data.operationId,
      },
    });
    expect(result.kind).toBe("ok");
    if (result.kind === "ok")
      expect(result.data).toMatchObject({ percentage: 37.5, state: "applied" });
    expect(
      (
        await host.invoke({
          ...base,
          operation: "observe",
          data: {
            flag: "checkout",
            environment: "stage",
            operationId: "missing",
          },
        })
      ).kind,
    ).toBe("hold");
    const lost = {
      flag: "lost",
      environment: "stage",
      operationId: "lost-operation",
      percentage: 60,
    };
    const timeout = await host.invoke({
      ...base,
      operation: "set",
      data: lost,
    });
    expect(timeout).toMatchObject({
      kind: "hold",
      reason: "timeout",
      effectMayHaveHappened: true,
    });
    const reconciled = await host.invoke({
      ...base,
      operation: "observe",
      data: {
        flag: lost.flag,
        environment: lost.environment,
        operationId: lost.operationId,
      },
    });
    expect(reconciled).toMatchObject({
      kind: "ok",
      data: { ...lost, state: "applied" },
    });
    const target = {
      flag: "lost",
      environment: "stage",
      operationId: "lost-target",
      experiment: "checkout",
      variant: "treatment",
    };
    expect(
      await host.invoke({ ...base, operation: "setTarget", data: target }),
    ).toMatchObject({
      kind: "hold",
      reason: "timeout",
      effectMayHaveHappened: true,
    });
    expect(
      await host.invoke({ ...base, operation: "observeTarget", data: target }),
    ).toMatchObject({
      kind: "ok",
      data: { ...target, state: "applied" },
    });
    for (const changed of [
      { experiment: "other" },
      { variant: "control" },
      { flag: "other" },
    ]) {
      expect(
        (
          await host.invoke({
            ...base,
            operation: "observeTarget",
            data: { ...target, ...changed },
          })
        ).kind,
      ).toBe("hold");
    }
    expect(
      (
        await host.invoke({
          ...base,
          operation: "observeTarget",
          data: {
            flag: target.flag,
            environment: target.environment,
            operationId: target.operationId,
          },
        })
      ).kind,
    ).toBe("ok");
  }, 15000);
}

test("flag failures through the host never succeed", async () => {
  const workspace = await mkdtemp(join(tmpdir(), "quatilo-flags-failure-"));
  folders.push(workspace);
  const plugin = join(workspace, "node_modules", "bad-flags");
  await mkdir(plugin, { recursive: true });
  await mkdir(join(workspace, "plugins"));
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "flags",
        version: 1,
        variables: [],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `
    export default request => {
      if (request.operation === "manifest") return {...request, data:null};
      const {flag} = request.data;
      if (flag === "error") throw Error("failed");
      if (flag === "timeout") return new Promise(resolve => setTimeout(() => resolve(null), 10000));
      if (flag === "missing") return null;
      if (flag === "invalid") return {...request, data:{}};
      const data = {...request.data, state: flag === "unknown" ? "unknown" : "applied",
        observedAt: flag === "late" ? "2026-12-11T23:59:00Z" : flag === "future" ? "2026-12-12T00:01:00Z" : "2026-12-12T00:00:00Z"};
      if (flag === "wrong") data.percentage = 99;
      if (flag === "target") data.environment = "other";
      if (flag === "directive") data.rollout = "advance";
      return {...request, data};
    };`,
  );
  await writeFile(
    join(workspace, "plugins/plugins.yaml"),
    "version: 1\nplugins:\n  - capability: flags\n    package: bad-flags\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  const host = await createCapabilityPlugins(
    workspace,
    {},
    {
      now: () => "2026-12-12T00:00:00Z",
    },
  );
  for (const [flag, reason] of [
    ["error", "failed"],
    ["timeout", "timeout"],
    ["missing", "invalid-response"],
    ["invalid", "invalid-response"],
    ["unknown", "unknown"],
    ["late", "stale"],
    ["future", "stale"],
    ["wrong", "unknown"],
    ["target", "invalid-response"],
    ["directive", "invalid-response"],
  ] as const) {
    const result = await host.invoke({
      capability: "flags",
      operation: "set",
      data: { flag, environment: "stage", operationId: "one", percentage: 20 },
      now: "2026-12-12T00:00:00Z",
      maxAgeMs: 1000,
    });
    expect(result.kind).toBe("hold");
    if (result.kind === "hold") {
      expect(result.reason).toBe(reason);
      expect(result.effectMayHaveHappened).toBe(true);
    }
  }
}, 15000);

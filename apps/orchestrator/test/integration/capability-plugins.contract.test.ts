import { afterAll, expect, test } from "bun:test";
import {
  cp,
  mkdir,
  mkdtemp,
  open,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pluginConformance } from "@quatilo/contracts/testing";
import { createCapabilityPlugins as createRealCapabilityPlugins } from "../../src/adapters/capability-plugins.ts";
import type { Clock } from "../../src/ports.ts";
import { capabilityPluginsContract } from "../../src/testing/capability-plugins.contract.ts";

const folders: string[] = [];
const createCapabilityPlugins = (
  folder: string,
  values: Readonly<Record<string, string>>,
  clock: Clock = { now: () => "2026-12-12T00:00:00Z" },
) => createRealCapabilityPlugins(folder, values, clock);
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

async function createEmpty() {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  return createCapabilityPlugins(folder, {});
}

async function createExample() {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(join(folder, "node_modules"), { recursive: true });
  await cp(
    join(process.cwd(), "examples/third-party-plugin"),
    join(folder, "node_modules", "example-company-metrics"),
    { recursive: true },
  );
  await writeFile(
    join(folder, "node_modules", "example-company-metrics", "index.js"),
    `export default async (request) => ({
      ...request,
      data: request.operation === "manifest" ? null : {
        ...request.data,
        ...(request.operation === "exists" ? { existence: "present" } : { value: 1, source: "example" }),
        observedAt: "2026-12-12T00:00:00Z"
      }
    });`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: example-company-metrics\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  return createCapabilityPlugins(folder, {});
}

capabilityPluginsContract(createEmpty, createExample);

test("registry changes invalidate even an unconfigured host", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugins = await createCapabilityPlugins(folder, {});
  expect(await plugins.generation()).not.toBeNull();
  await mkdir(join(folder, "plugins"), { recursive: true });
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins: []\n",
  );
  expect(await plugins.generation()).toBeNull();
});

test("changed provider inputs invalidate the generation during and after a call", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "example-company-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await cp(join(process.cwd(), "examples/third-party-plugin"), plugin, {
    recursive: true,
  });
  const registry = join(folder, "plugins", "plugins.yaml");
  await writeFile(
    registry,
    "version: 1\nplugins:\n  - capability: metrics\n    package: example-company-metrics\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  const values: Record<string, string> = {};
  const plugins = await createCapabilityPlugins(folder, values);
  const generation = await plugins.generation();
  const answer = plugins.invoke({
    capability: "metrics",
    operation: "exists",
    data: { metric: "orders", service: "shop", environment: "stage" },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  await writeFile(registry, "version: 1\nplugins: []\n");
  expect((await answer).kind).not.toBe("ok");
  expect(await plugins.generation()).toBeNull();
  const restarted = await createCapabilityPlugins(folder, values);
  expect(await restarted.generation()).not.toBe(generation);
});

test("only relevant variable changes invalidate the host, without exposing secrets", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "example-company-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await cp(join(process.cwd(), "examples/third-party-plugin"), plugin, {
    recursive: true,
  });
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: ["TOKEN"],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: example-company-metrics\n    version: 1\n    variables: [TOKEN]\n    timeoutMs: 2000\n",
  );
  const values = { TOKEN: "secret-password", OTHER: "one" };
  const plugins = await createCapabilityPlugins(folder, values);
  const generation = await plugins.generation();
  expect(generation).not.toContain(values.TOKEN);
  values.OTHER = "two";
  expect(await plugins.generation()).toBe(generation);
  values.TOKEN = "changed-password";
  expect(await plugins.generation()).toBeNull();
  values.TOKEN = "secret-password";
  expect(await plugins.generation()).toBeNull();
});

test("a changed provider entry invalidates its host", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "example-company-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await cp(join(process.cwd(), "examples/third-party-plugin"), plugin, {
    recursive: true,
  });
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: example-company-metrics\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  const plugins = await createCapabilityPlugins(folder, {});
  await writeFile(join(plugin, "index.js"), "// changed\n");
  expect(await plugins.generation()).toBeNull();
});

test("a failed configuration read invalidates the host permanently", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  let fail = false;
  const plugins = await createRealCapabilityPlugins(
    folder,
    {},
    { now: () => "2026-12-12T00:00:00Z" },
    async () => {
      if (fail) throw new Error("secret must not escape");
      return {};
    },
  );
  expect(await plugins.generation()).not.toBeNull();
  fail = true;
  expect(await plugins.generation()).toBeNull();
  fail = false;
  expect(await plugins.generation()).toBeNull();
});

pluginConformance(
  {
    capability: "metrics",
    version: 1,
    operation: "observe",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: "2026-12-12T00:00:00Z",
    },
  },
  async (request) => {
    const plugins = await createExample();
    const answer = await plugins.invoke({
      ...request,
      now: "2026-12-12T00:00:00Z",
      maxAgeMs: 1000,
    });
    if (answer.kind !== "ok") throw new Error("example was refused");
    return { ...request, data: answer.data };
  },
);

test("loads an independent provider from the workspace node_modules", async () => {
  const plugins = await createExample();
  const answer = await plugins.invoke({
    capability: "metrics",
    operation: "observe",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: "2026-12-12T00:00:00Z",
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(answer.kind).toBe("ok");
  const wrongCapability = await plugins.invoke({
    capability: "flags",
    operation: "set",
    data: {
      flag: "orders",
      environment: "stage",
      percentage: 100,
      operationId: "op",
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(wrongCapability.kind).toBe("refuse");
  const invalidWindow = await plugins.invoke({
    capability: "metrics",
    operation: "observe",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-12T00:00:00Z",
      windowEnd: "2026-12-11T23:59:00Z",
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(invalidWindow.kind).toBe("refuse");
  for (const operation of ["manifest", "__proto__"]) {
    expect(
      (
        await plugins.invoke({
          capability: "metrics",
          operation,
          data: {},
          now: "2026-12-12T00:00:00Z",
          maxAgeMs: 1000,
        })
      ).kind,
    ).toBe("refuse");
  }
});

test("uses the clock after the provider returns and still holds future or stale observations", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-clock-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "clock-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: [],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `export default request => request.operation === "manifest" ? {...request, data:null} : {...request, data:{...request.data, value:1, source:"test", observedAt:request.data.metric === "future" ? "2026-12-12T00:00:03Z" : request.data.metric === "stale" ? "2026-12-11T23:59:00Z" : "2026-12-12T00:00:01Z"}}`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: clock-metrics\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  const clock = { now: () => "2026-12-12T00:00:02Z" };
  const plugins = await createCapabilityPlugins(folder, {}, clock);
  for (const [metric, expected] of [
    ["fresh", "ok"],
    ["future", "hold"],
    ["stale", "hold"],
  ] as const) {
    const answer = await plugins.invoke({
      capability: "metrics",
      operation: "observe",
      data: {
        metric,
        service: "shop",
        environment: "stage",
        windowStart: "2026-12-11T23:59:00Z",
        windowEnd: "2026-12-12T00:00:00Z",
      },
      now: "2026-12-12T00:00:00Z",
      maxAgeMs: 30000,
    });
    expect(answer.kind).toBe(expected);
    if (expected === "hold" && answer.kind === "hold")
      expect(answer.reason).toBe("stale");
  }
});

test("accepts an observation produced after a real invocation starts", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-real-clock-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "real-clock-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: [],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `export default async request => { if (request.operation === "manifest") return {...request, data:null}; await Bun.sleep(25); return {...request, data:{...request.data, value:1, source:"test", observedAt:new Date().toISOString()}}; }`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: real-clock-metrics\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  const plugins = await createRealCapabilityPlugins(folder, {});
  const before = new Date().toISOString();
  const answer = await plugins.invoke({
    capability: "metrics",
    operation: "observe",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: "2026-12-12T00:00:00Z",
    },
    now: before,
    maxAgeMs: 30000,
  });
  expect(answer.kind).toBe("ok");
  if (answer.kind === "ok")
    expect(
      Date.parse((answer.data as { observedAt: string }).observedAt),
    ).toBeGreaterThan(Date.parse(before));
});

test("refuses a missing or incompatible package before serving", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(join(folder, "node_modules"), { recursive: true });
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: example-company-metrics\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  await expect(createCapabilityPlugins(folder, {})).rejects.toThrow();
  await cp(
    join(process.cwd(), "examples/third-party-plugin"),
    join(folder, "node_modules", "example-company-metrics"),
    { recursive: true },
  );
  await writeFile(
    join(folder, "node_modules", "example-company-metrics", "package.json"),
    JSON.stringify({
      quatilo: { capability: "metrics", version: 2, entry: "index.js" },
    }),
  );
  await expect(createCapabilityPlugins(folder, {})).rejects.toThrow();
  await writeFile(
    join(folder, "node_modules", "example-company-metrics", "package.json"),
    JSON.stringify({
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: ["OTHER"],
        entry: "index.js",
      },
    }),
  );
  await expect(createCapabilityPlugins(folder, {})).rejects.toThrow();
});

test("refuses package links that escape workspace node_modules", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(join(folder, "node_modules"), { recursive: true });
  await cp(
    join(process.cwd(), "examples/third-party-plugin"),
    join(folder, "outside"),
    { recursive: true },
  );
  await symlink(
    join(folder, "outside"),
    join(folder, "node_modules", "example-company-metrics"),
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: example-company-metrics\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  await expect(createCapabilityPlugins(folder, {})).rejects.toThrow();
});

test("invalid registry stops startup before the fact reader connects", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  await mkdir(join(folder, "plugins"), { recursive: true });
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 7\nplugins: []\n",
  );
  const child = Bun.spawn(
    [
      process.execPath,
      join(process.cwd(), "apps/orchestrator/src/main.ts"),
      "serve",
      "--workspace",
      folder,
    ],
    {
      env: { DATABASE_URL: "postgres://invalid:invalid@127.0.0.1:1/invalid" },
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [output, code] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  expect(code).toBe(1);
  expect(output).toContain("invalid plugins registry");
  expect(output).not.toContain("reads facts after");
});

test("does not inherit another provider's variables", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "env-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, ".env"),
    "OTHER=from-dotenv\nDATABASE_URL=from-dotenv\n",
  );
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: ["OWN"],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `export default request => request.operation === "manifest" ? {...request, data: null} : {...request, data: {...request.data, value: process.env.OWN === "yes" && !process.env.OTHER && !process.env.DATABASE_URL && !process.env.HOME ? 1 : 0, source: "test", observedAt: "2026-12-12T00:00:00Z"}}`,
  );
  const other = join(folder, "node_modules", "env-flags");
  await mkdir(other, { recursive: true });
  await writeFile(
    join(other, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "flags",
        version: 1,
        variables: ["OTHER"],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(other, "index.js"),
    `export default request => request.operation === "manifest" ? {...request, data:null} : {...request, data:{...request.data, percentage:process.env.OTHER === "secret" && !process.env.OWN ? 100 : 0, state:"applied", observedAt:"2026-12-12T00:00:00Z"}}`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: env-metrics\n    version: 1\n    variables: [OWN]\n    timeoutMs: 2000\n  - capability: flags\n    package: env-flags\n    version: 1\n    variables: [OTHER]\n    timeoutMs: 2000\n",
  );
  const plugins = await createCapabilityPlugins(folder, {
    OWN: "yes",
    OTHER: "secret",
    DATABASE_URL: "secret",
  });
  const answer = await plugins.invoke({
    capability: "metrics",
    operation: "observe",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: "2026-12-12T00:00:00Z",
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(answer.kind).toBe("ok");
  if (answer.kind === "ok")
    expect((answer.data as { value: number }).value).toBe(1);
  const flags = await plugins.invoke({
    capability: "flags",
    operation: "set",
    data: {
      flag: "feature",
      environment: "stage",
      percentage: 100,
      operationId: "op",
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(flags.kind).toBe("ok");
});

test("invalid, missing, late and unknown responses hold rather than succeed", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "bad-deploy");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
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
    `export default request => {
  if (request.operation === "manifest") return {...request, data: null};
  if (request.data.version === "hang") return new Promise(resolve => setTimeout(() => resolve(null), 10000));
  if (request.data.version === "invalid") return {...request, data: {}};
  return {...request, data: {...request.data, state: request.data.version === "unknown" ? "unknown" : "applied", observedAt: "2026-12-12T00:00:00Z"}};
}`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: deploy\n    package: bad-deploy\n    version: 1\n    variables: []\n    timeoutMs: 1000\n",
  );
  let now = "2026-12-12T00:00:00Z";
  const plugins = await createCapabilityPlugins(folder, {}, { now: () => now });
  for (const [version, reason] of [
    ["hang", "timeout"],
    ["invalid", "invalid-response"],
    ["unknown", "unknown"],
    ["late", "stale"],
  ] as const) {
    now = version === "late" ? "2026-12-12T00:01:00Z" : "2026-12-12T00:00:00Z";
    const answer = await plugins.invoke({
      capability: "deploy",
      operation: "deploy",
      data: {
        service: "shop",
        environment: "stage",
        version,
        operationId: "op1",
      },
      now: version === "late" ? "2026-12-12T00:01:00Z" : "2026-12-12T00:00:00Z",
      maxAgeMs: 1000,
    });
    expect(answer.kind).toBe("hold");
    if (answer.kind === "hold") {
      expect(answer.reason).toBe(reason);
      expect(answer.effectMayHaveHappened).toBe(true);
    }
  }
});

test("enriched effects retain uncertainty and split configuration requires reconciled history", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-split-"));
  folders.push(folder);
  for (const capability of ["experiments", "flags"]) {
    const plugin = join(folder, "node_modules", `lost-${capability}`);
    await mkdir(plugin, { recursive: true });
    await writeFile(
      join(plugin, "package.json"),
      JSON.stringify({
        type: "module",
        quatilo: { capability, version: 1, variables: [], entry: "index.js" },
      }),
    );
    await writeFile(
      join(plugin, "index.js"),
      `export default request => { if (request.operation === "manifest") return {...request, data:null}; throw new Error("lost response"); }`,
    );
  }
  await mkdir(join(folder, "plugins"), { recursive: true });
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: experiments\n    package: lost-experiments\n    version: 1\n    variables: []\n    timeoutMs: 2000\n  - capability: flags\n    package: lost-flags\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  const host = await createCapabilityPlugins(folder, {});
  const common = { now: "2026-12-12T00:00:00Z", maxAgeMs: 1000 };
  const split = {
    capability: "experiments" as const,
    operation: "configureSplit",
    data: {
      experiment: "checkout",
      operationId: "op",
      variants: ["control", "treatment"],
      allocations: [50, 50],
      flag: "checkout-flag",
      treatment: "treatment",
    },
    ...common,
  };
  for (const experimentHistory of [
    { kind: "unknown" as const },
    { kind: "known" as const, unresolved: ["checkout"] },
  ])
    expect(await host.invoke({ ...split, experimentHistory })).toMatchObject({
      kind: "hold",
      reason: "unknown",
      effectMayHaveHappened: false,
    });
  expect(
    await host.invoke({
      ...split,
      experimentHistory: { kind: "known", unresolved: [] },
    }),
  ).toMatchObject({
    kind: "hold",
    reason: "failed",
    effectMayHaveHappened: true,
  });
  for (const request of [
    {
      capability: "experiments" as const,
      operation: "end",
      data: { experiment: "checkout", operationId: "end" },
    },
    {
      capability: "flags" as const,
      operation: "setTarget",
      data: {
        flag: "checkout-flag",
        environment: "stage",
        operationId: "op",
        experiment: "checkout",
        variant: "treatment",
      },
    },
  ])
    expect(await host.invoke({ ...request, ...common })).toMatchObject({
      kind: "hold",
      reason: "failed",
      effectMayHaveHappened: true,
    });
});

test("actual process host checks reconciliation identity, kind and evidence window", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-reconcile-"));
  folders.push(folder);
  for (const capability of ["experiments", "flags", "metrics"]) {
    const plugin = join(folder, "node_modules", `reconcile-${capability}`);
    await mkdir(plugin, { recursive: true });
    await writeFile(
      join(plugin, "package.json"),
      JSON.stringify({
        type: "module",
        quatilo: { capability, version: 1, variables: [], entry: "index.js" },
      }),
    );
    await writeFile(
      join(plugin, "index.js"),
      `export default request => {
        if (request.operation === "manifest") return {...request, data:null};
        const {operationId, minimumSample, rules, ...rest} = request.data;
        if (request.capability === "metrics") return {...request, data:{...rest, value:1, ...(request.operation === "observeEvidence" || rest.metric === "enriched" || rest.metric === "group" ? {sampleCount:1, anomalies:[]} : {}), ...(rest.metric === "group" ? {experiment:"checkout", variant:"treatment"} : {}), source:"test", observedAt:"2026-12-12T00:00:01Z"}};
        let data = {...request.data, state:request.operation === "observeEnd" ? "ended" : "applied", observedAt:"2026-12-12T00:00:01Z"};
        if (operationId === "variant") data.variants = ["control", "other"], data.treatment = "other";
        if (operationId === "allocation") data.allocations = [40, 60];
        if (operationId === "flag") data.flag = "other";
        if (operationId === "treatment") data.treatment = "control";
        if (operationId === "target-experiment") data.experiment = "other";
        if (operationId === "target-variant") data.variant = "control";
        if (operationId === "unknown") data.state = "unknown";
        if (operationId === "wrong-kind") data = {...data, variants:["control","treatment"], allocations:[50,50], flag:"flag", treatment:"treatment", state:"applied"};
        return {...request, data};
      }`,
    );
  }
  await mkdir(join(folder, "plugins"), { recursive: true });
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    `version: 1
plugins:
  - capability: experiments
    package: reconcile-experiments
    version: 1
    variables: []
    timeoutMs: 2000
  - capability: flags
    package: reconcile-flags
    version: 1
    variables: []
    timeoutMs: 2000
  - capability: metrics
    package: reconcile-metrics
    version: 1
    variables: []
    timeoutMs: 2000
`,
  );
  const host = await createCapabilityPlugins(
    folder,
    {},
    { now: () => "2026-12-12T00:00:01Z" },
  );
  const common = { now: "2026-12-12T00:00:00Z", maxAgeMs: 1000 };
  const split = {
    capability: "experiments" as const,
    operation: "observeSplit",
    data: {
      experiment: "checkout",
      operationId: "ok",
      variants: ["control", "treatment"],
      allocations: [50, 50],
      flag: "flag",
      treatment: "treatment",
    },
    ...common,
  };
  expect((await host.invoke(split)).kind).toBe("ok");
  for (const operationId of [
    "variant",
    "allocation",
    "flag",
    "treatment",
    "unknown",
  ]) {
    expect(
      (await host.invoke({ ...split, data: { ...split.data, operationId } }))
        .kind,
    ).toBe("hold");
  }
  const target = {
    capability: "flags" as const,
    operation: "observeTarget",
    data: {
      flag: "flag",
      environment: "stage",
      operationId: "ok",
      experiment: "checkout",
      variant: "treatment",
    },
    ...common,
  };
  expect((await host.invoke(target)).kind).toBe("ok");
  for (const operationId of [
    "target-experiment",
    "target-variant",
    "flag",
    "unknown",
  ]) {
    expect(
      (await host.invoke({ ...target, data: { ...target.data, operationId } }))
        .kind,
    ).toBe("hold");
  }
  const end = {
    capability: "experiments" as const,
    operation: "observeEnd",
    data: { experiment: "checkout", operationId: "ok" },
    ...common,
  };
  expect((await host.invoke(end)).kind).toBe("ok");
  for (const operationId of ["wrong-kind", "unknown"]) {
    expect(
      (await host.invoke({ ...end, data: { ...end.data, operationId } })).kind,
    ).toBe("hold");
  }
  const evidence = {
    capability: "metrics" as const,
    operation: "observeEvidence",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: "2026-12-12T00:00:01Z",
      minimumSample: 1,
      rules: [],
    },
    ...common,
  };
  expect((await host.invoke(evidence)).kind).toBe("ok");
  expect(
    (
      await host.invoke({
        ...evidence,
        data: { ...evidence.data, windowEnd: "2026-12-12T00:00:02Z" },
      })
    ).kind,
  ).toBe("hold");
  const { minimumSample: _, rules: __, ...legacyData } = evidence.data;
  const legacy = { ...evidence, operation: "observe", data: legacyData };
  expect((await host.invoke(legacy)).kind).toBe("ok");
  expect(
    (
      await host.invoke({
        ...legacy,
        data: { ...legacyData, windowEnd: "2026-12-12T00:00:02Z" },
      })
    ).kind,
  ).toBe("ok");
  for (const metric of ["enriched", "group"]) {
    expect(
      await host.invoke({ ...legacy, data: { ...legacyData, metric } }),
    ).toMatchObject({ kind: "hold", reason: "invalid-response" });
  }
});

test("an exception never leaks a plugin variable", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "failing-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: ["SECRET"],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `export default request => { if(request.operation === "manifest") return {...request, data:null}; throw new Error(process.env.SECRET); }`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: failing-metrics\n    version: 1\n    variables: [SECRET]\n    timeoutMs: 2000\n",
  );
  await expect(createCapabilityPlugins(folder, {})).rejects.toThrow();
  const plugins = await createCapabilityPlugins(folder, {
    SECRET: "private-test-value",
  });
  const answer = await plugins.invoke({
    capability: "metrics",
    operation: "observe",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: "2026-12-12T00:00:00Z",
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(answer.kind).toBe("hold");
  expect(JSON.stringify(answer)).not.toContain("private-test-value");
});

test("invalid protocol, excess output, exit and changed version hold", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "protocol-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: [],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `export default request => {
      if (request.operation === "manifest") return {...request, data:null};
      if (request.data.metric === "exit") process.exit(1);
      if (request.data.metric === "keepalive") setInterval(() => {}, 10000);
      if (request.data.metric === "garbage") process.stdout.write("not-json");
      if (request.data.metric === "large") process.stdout.write("x".repeat(70000));
      return {...request, version: request.data.metric === "version" ? 2 : 1, data: {...request.data, value:1, source:"test", observedAt:"2026-12-12T00:00:00Z"}};
    }`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: protocol-metrics\n    version: 1\n    variables: []\n    timeoutMs: 2000\n",
  );
  const plugins = await createCapabilityPlugins(folder, {});
  for (const metric of ["exit", "garbage", "large", "version"]) {
    const answer = await plugins.invoke({
      capability: "metrics",
      operation: "observe",
      data: {
        metric,
        service: "shop",
        environment: "stage",
        windowStart: "2026-12-11T23:59:00Z",
        windowEnd: "2026-12-12T00:00:00Z",
      },
      now: "2026-12-12T00:00:00Z",
      maxAgeMs: 1000,
    });
    expect(answer.kind).toBe("hold");
  }
  const answer = await plugins.invoke({
    capability: "metrics",
    operation: "observe",
    data: {
      metric: "keepalive",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: "2026-12-12T00:00:00Z",
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(answer.kind).toBe("ok");
});

test("timeout terminates the provider's process group", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "slow-metrics");
  const marker = join(folder, "late-effect");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: ["MARKER"],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `export default request => {
    if (request.operation === "manifest") return {...request, data:null};
    Bun.spawn([process.execPath, "-e", "await Bun.write(process.env.MARKER + '-started', 'yes'); setTimeout(() => Bun.write(process.env.MARKER, 'late'), 1500)"], {env:{MARKER:process.env.MARKER}, stdout:"ignore", stderr:"ignore"});
    return new Promise(resolve => setTimeout(() => resolve(null), 10000));
  }`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: slow-metrics\n    version: 1\n    variables: [MARKER]\n    timeoutMs: 1000\n",
  );
  const plugins = await createCapabilityPlugins(folder, { MARKER: marker });
  const answer = await plugins.invoke({
    capability: "metrics",
    operation: "observe",
    data: {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-11T23:59:00Z",
      windowEnd: "2026-12-12T00:00:00Z",
    },
    now: "2026-12-12T00:00:00Z",
    maxAgeMs: 1000,
  });
  expect(answer.kind).toBe("hold");
  if (answer.kind === "hold") expect(answer.reason).toBe("timeout");
  expect(await Bun.file(`${marker}-started`).text()).toBe("yes");
  await Bun.sleep(1600);
  expect(
    await stat(marker).then(
      () => true,
      () => false,
    ),
  ).toBe(false);
});

test("does not inherit an open file handle from the host", async () => {
  const folder = await mkdtemp(join(tmpdir(), "quatilo-plugin-"));
  folders.push(folder);
  const plugin = join(folder, "node_modules", "fd-metrics");
  await mkdir(join(folder, "plugins"), { recursive: true });
  await mkdir(plugin, { recursive: true });
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "metrics",
        version: 1,
        variables: ["FD"],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `import {readFileSync} from "node:fs";
    export default request => {
      if (request.operation === "manifest") return {...request, data:null};
      let inherited = false;
      try { inherited = readFileSync(Number(process.env.FD), "utf8") === "parent-only"; } catch {}
      return {...request, data:{...request.data, value:inherited ? 0 : 1, source:"test", observedAt:"2026-12-12T00:00:00Z"}};
    }`,
  );
  await writeFile(
    join(folder, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: fd-metrics\n    version: 1\n    variables: [FD]\n    timeoutMs: 2000\n",
  );
  await writeFile(join(folder, "parent-file"), "parent-only");
  const handle = await open(join(folder, "parent-file"), "r");
  try {
    const plugins = await createCapabilityPlugins(folder, {
      FD: String(handle.fd),
    });
    const answer = await plugins.invoke({
      capability: "metrics",
      operation: "observe",
      data: {
        metric: "orders",
        service: "shop",
        environment: "stage",
        windowStart: "2026-12-11T23:59:00Z",
        windowEnd: "2026-12-12T00:00:00Z",
      },
      now: "2026-12-12T00:00:00Z",
      maxAgeMs: 1000,
    });
    expect(answer.kind).toBe("ok");
    if (answer.kind === "ok")
      expect((answer.data as { value: number }).value).toBe(1);
  } finally {
    await handle.close();
  }
});

import { afterAll, describe, expect, test } from "bun:test";
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCapabilityPlugins } from "../../src/adapters/capability-plugins.ts";
import { metricsProviderContract } from "../../src/testing/metrics-provider.contract.ts";

const folders: string[] = [];
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

for (const kind of ["disk", "mock"] as const) {
  describe(kind, () => {
    metricsProviderContract(async (scenario, now = "2026-12-12T00:01:00Z") => {
      const root = await mkdtemp(join(tmpdir(), "quatilo-metrics-"));
      folders.push(root);
      const workspace = join(root, "workspace");
      const name = `quatilo-metrics-${kind}`;
      const variable =
        kind === "disk" ? "METRICS_SCENARIO_FILE" : "METRICS_MOCK_SCENARIO";
      const file = join(root, "scenario.json");
      await mkdir(join(workspace, "plugins"), { recursive: true });
      await mkdir(join(workspace, "node_modules"), { recursive: true });
      await cp(
        join(process.cwd(), "examples", `metrics-${kind}`),
        join(workspace, "node_modules", name),
        { recursive: true },
      );
      if (kind === "mock") {
        const entry = join(workspace, "node_modules", name, "index.js");
        const source = await readFile(entry, "utf8");
        await writeFile(
          entry,
          `globalThis.fetch = () => { throw new Error("network forbidden"); };\n${source}`,
        );
      }
      await writeFile(file, JSON.stringify(scenario));
      await writeFile(
        join(workspace, "plugins", "plugins.yaml"),
        `version: 1\nplugins:\n  - capability: metrics\n    package: ${name}\n    version: 1\n    variables: [${variable}]\n    timeoutMs: 2000\n`,
      );
      return createCapabilityPlugins(
        workspace,
        { [variable]: kind === "disk" ? file : JSON.stringify(scenario) },
        { now: () => now },
      );
    });
  });
}

for (const kind of ["disk", "mock"] as const) {
  test(`${kind} provider preserves evidence and matches exact group`, async () => {
    const root = await mkdtemp(join(tmpdir(), "quatilo-metrics-provider-"));
    folders.push(root);
    const file = join(root, "scenario.json");
    const data = {
      metric: "orders",
      service: "shop",
      environment: "stage",
      windowStart: "2026-12-12T00:00:00Z",
      windowEnd: "2026-12-12T00:01:00Z",
      experiment: "checkout",
      variant: "treatment",
      minimumSample: 10,
      rules: ["latency"],
    };
    const { minimumSample: _minimumSample, rules: _rules, ...identity } = data;
    const observation = {
      ...identity,
      value: 0,
      sampleCount: 1,
      anomalies: [{ rule: "wrong", state: "unknown" }],
      source: kind,
      observedAt: data.windowEnd,
    };
    const resource = {
      metric: data.metric,
      service: data.service,
      environment: data.environment,
    };
    const scenario = {
      now: data.windowEnd,
      resources: [resource],
      observations: [{ availableAt: data.windowEnd, observation }],
    };
    await writeFile(file, JSON.stringify(scenario));
    const variable =
      kind === "disk" ? "METRICS_SCENARIO_FILE" : "METRICS_MOCK_SCENARIO";
    const previous = process.env[variable];
    process.env[variable] = kind === "disk" ? file : JSON.stringify(scenario);
    try {
      const provider = (
        await import(`../../../../examples/metrics-${kind}/index.js`)
      ).default;
      const request = {
        capability: "metrics",
        version: 1,
        operation: "observeEvidence",
        data,
      };
      expect((await provider(request)).data).toEqual(observation);
      await expect(
        Promise.resolve().then(() =>
          provider({ ...request, data: { ...data, variant: "control" } }),
        ),
      ).rejects.toThrow();
      expect(
        (await provider({ ...request, operation: "exists", data: resource }))
          .data,
      ).toEqual({
        ...resource,
        existence: "present",
        observedAt: scenario.now,
      });
      expect(
        (
          await provider({
            ...request,
            operation: "exists",
            data: { ...resource, service: "other" },
          })
        ).data,
      ).toEqual({
        ...resource,
        service: "other",
        existence: "absent",
        observedAt: scenario.now,
      });
      for (const invalid of [
        { ...scenario, resources: [{}] },
        { ...scenario, now: "2026-02-30T00:00:00Z" },
      ]) {
        if (kind === "disk") await writeFile(file, JSON.stringify(invalid));
        else process.env[variable] = JSON.stringify(invalid);
        await expect(
          Promise.resolve().then(() =>
            provider({ ...request, operation: "exists", data: resource }),
          ),
        ).rejects.toThrow();
      }
    } finally {
      if (previous === undefined) delete process.env[variable];
      else process.env[variable] = previous;
    }
  });
}

test("disk clock can advance without changing workspace files", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-metrics-clock-"));
  folders.push(root);
  const workspace = join(root, "workspace");
  const plugin = join(workspace, "node_modules", "quatilo-metrics-disk");
  const file = join(root, "scenario.json");
  await mkdir(join(workspace, "plugins"), { recursive: true });
  await mkdir(join(workspace, "node_modules"), { recursive: true });
  await cp(join(process.cwd(), "examples/metrics-disk"), plugin, {
    recursive: true,
  });
  const registry =
    "version: 1\nplugins:\n  - capability: metrics\n    package: quatilo-metrics-disk\n    version: 1\n    variables: [METRICS_SCENARIO_FILE]\n    timeoutMs: 2000\n";
  await writeFile(join(workspace, "plugins", "plugins.yaml"), registry);
  const workspaceFiles = [
    join(workspace, "plugins", "plugins.yaml"),
    join(plugin, "package.json"),
    join(plugin, "index.js"),
  ];
  const before = await Promise.all(
    workspaceFiles.map((path) => readFile(path, "utf8")),
  );
  const data = {
    metric: "orders",
    service: "shop",
    environment: "stage",
    windowStart: "2026-12-12T00:00:00Z",
    windowEnd: "2026-12-12T00:01:00Z",
  };
  const observation = {
    ...data,
    value: 1,
    source: "disk",
    observedAt: data.windowEnd,
  };
  const scenario = {
    now: data.windowStart,
    observations: [{ availableAt: data.windowEnd, observation }],
  };
  await writeFile(file, JSON.stringify(scenario));
  const host = await createCapabilityPlugins(
    workspace,
    { METRICS_SCENARIO_FILE: file },
    { now: () => "2026-12-12T00:01:00Z" },
  );
  const request = {
    capability: "metrics" as const,
    operation: "observe",
    data,
    now: data.windowEnd,
    maxAgeMs: 1000,
  };
  expect((await host.invoke(request)).kind).toBe("hold");
  await writeFile(file, JSON.stringify({ ...scenario, now: data.windowEnd }));
  expect((await host.invoke(request)).kind).toBe("ok");
  expect(
    await Promise.all(workspaceFiles.map((path) => readFile(path, "utf8"))),
  ).toEqual(before);
  await rm(file);
  expect((await host.invoke(request)).kind).toBe("hold");
});

test("metrics faults are holds and never expose provider errors", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-metrics-fault-"));
  folders.push(root);
  const plugin = join(root, "node_modules", "fault-metrics");
  await mkdir(join(root, "plugins"), { recursive: true });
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
      if (request.data.metric === "timeout") return new Promise(resolve => setTimeout(resolve, 10000));
      if (request.data.metric === "error") throw new Error("provider-private-text");
      if (request.data.metric === "invalid") return {...request, data:{}};
      return {...request, data:{...request.data, metric:"wrong", value:1, source:"fault", observedAt:"2026-12-12T00:01:00Z"}};
    }`,
  );
  await writeFile(
    join(root, "plugins", "plugins.yaml"),
    "version: 1\nplugins:\n  - capability: metrics\n    package: fault-metrics\n    version: 1\n    variables: []\n    timeoutMs: 1000\n",
  );
  const host = await createCapabilityPlugins(root, {});
  for (const [metric, reason] of [
    ["timeout", "timeout"],
    ["error", "failed"],
    ["invalid", "invalid-response"],
    ["mismatch", "invalid-response"],
  ] as const) {
    const result = await host.invoke({
      capability: "metrics",
      operation: "observe",
      data: {
        metric,
        service: "shop",
        environment: "stage",
        windowStart: "2026-12-12T00:00:00Z",
        windowEnd: "2026-12-12T00:01:00Z",
      },
      now: "2026-12-12T00:01:00Z",
      maxAgeMs: 1000,
    });
    expect(result).toEqual({
      kind: "hold",
      reason,
      effectMayHaveHappened: false,
    });
    expect(JSON.stringify(result)).not.toContain("provider-private-text");
  }
});

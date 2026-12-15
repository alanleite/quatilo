import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, expect, setDefaultTimeout, test } from "bun:test";
import { experimentSimulatorContract } from "../../src/testing/experiment-simulator.contract.ts";
import { createDiskExperimentSimulator } from "../../src/adapters/experiment-simulator.ts";
import diskPlugin from "../../src/adapters/experiment-disk-plugin.ts";
import { createExperimentServiceMock } from "../../src/adapters/experiment-service-mock.ts";
import { createCapabilityPlugins } from "../../src/adapters/capability-plugins.ts";
import type { ExperimentSimulator } from "../../src/ports.ts";

const processTimeoutMs = 3_000;
const processSlotsPerCase = 50;
setDefaultTimeout(processTimeoutMs * processSlotsPerCase);
const faultFixtureTimeoutMs = 2_000;

const folders: string[] = [];
afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

experimentSimulatorContract(async () => {
  const directory = await mkdtemp(join(tmpdir(), "quatilo-experiment-"));
  folders.push(directory);
  return createDiskExperimentSimulator(directory);
});

for (const kind of ["disk", "mock"] as const) {
  experimentSimulatorContract(async () => {
    const root = await mkdtemp(
      join(tmpdir(), `quatilo-experiment-host-${kind}-`),
    );
    folders.push(root);
    const directory = join(root, "data");
    const plugin = join(root, "node_modules", `experiment-${kind}`);
    await mkdir(directory, { recursive: true });
    await mkdir(plugin, { recursive: true });
    await mkdir(join(root, "plugins"), { recursive: true });
    const build = await Bun.build({
      entrypoints: [
        `apps/orchestrator/src/adapters/experiment-${kind}-plugin.ts`,
      ],
      outdir: plugin,
      target: "bun",
    });
    if (!build.success) throw new Error("plugin build failed");
    await writeFile(
      join(plugin, "package.json"),
      JSON.stringify({
        type: "module",
        quatilo: {
          capability: "experiments",
          version: 1,
          variables: ["EXPERIMENTS_DIRECTORY"],
          entry: `experiment-${kind}-plugin.js`,
        },
      }),
    );
    await writeFile(
      join(root, "plugins", "plugins.yaml"),
      `version: 1\nplugins:\n  - capability: experiments\n    package: experiment-${kind}\n    version: 1\n    variables: [EXPERIMENTS_DIRECTORY]\n    timeoutMs: ${processTimeoutMs}\n`,
    );
    const host = await createCapabilityPlugins(root, {
      EXPERIMENTS_DIRECTORY: directory,
    });
    const simulator: ExperimentSimulator = {
      async invoke(request, now) {
        const { operation, ...data } = request;
        const result = await host.invoke({
          capability: "experiments",
          operation,
          data,
          now: new Date().toISOString(),
          maxAgeMs: 10000,
          experimentHistory: { kind: "known", unresolved: [] },
        });
        if (result.kind === "hold" && result.reason === "timeout")
          throw new Error(
            `experiment ${kind} plugin timed out on ${operation}`,
          );
        return result.kind === "ok"
          ? { ...(result.data as object), observedAt: now }
          : null;
      },
    };
    return simulator;
  });
}

for (const kind of ["disk", "mock"] as const) {
  test(`${kind} process reconciles lost split and end responses against intent`, async () => {
    const root = await mkdtemp(
      join(tmpdir(), `quatilo-experiment-lost-${kind}-`),
    );
    folders.push(root);
    const directory = join(root, "data");
    const plugin = join(root, "node_modules", `experiment-${kind}`);
    await mkdir(directory, { recursive: true });
    await mkdir(plugin, { recursive: true });
    await mkdir(join(root, "plugins"), { recursive: true });
    const build = await Bun.build({
      entrypoints: [
        `apps/orchestrator/src/adapters/experiment-${kind}-plugin.ts`,
      ],
      outdir: plugin,
      target: "bun",
    });
    if (!build.success) throw new Error("plugin build failed");
    await writeFile(
      join(plugin, "index.js"),
      `
      import plugin from "./experiment-${kind}-plugin.js";
      export default async request => {
        const answer = await plugin(request);
        if (request.operation === "configureSplit" || request.operation === "end")
          await new Promise(() => {});
        return answer;
      };
    `,
    );
    await writeFile(
      join(plugin, "package.json"),
      JSON.stringify({
        type: "module",
        quatilo: {
          capability: "experiments",
          version: 1,
          variables: ["EXPERIMENTS_DIRECTORY"],
          entry: "index.js",
        },
      }),
    );
    await writeFile(
      join(root, "plugins", "plugins.yaml"),
      `version: 1\nplugins:\n  - capability: experiments\n    package: experiment-${kind}\n    version: 1\n    variables: [EXPERIMENTS_DIRECTORY]\n    timeoutMs: ${faultFixtureTimeoutMs}\n`,
    );
    const host = await createCapabilityPlugins(root, {
      EXPERIMENTS_DIRECTORY: directory,
    });
    const base = {
      capability: "experiments" as const,
      now: new Date().toISOString(),
      maxAgeMs: 10000,
    };
    const split = {
      experiment: "checkout",
      operationId: "split",
      variants: ["control", "treatment"],
      allocations: [25, 75],
      flag: "flag",
      treatment: "treatment",
    };
    expect(
      await host.invoke({
        ...base,
        operation: "configureSplit",
        data: split,
        experimentHistory: { kind: "known", unresolved: [] },
      }),
    ).toMatchObject({
      kind: "hold",
      reason: "timeout",
      effectMayHaveHappened: true,
    });
    expect(
      (await host.invoke({ ...base, operation: "observeSplit", data: split }))
        .kind,
    ).toBe("ok");
    for (const changed of [
      { variants: ["control", "other"], treatment: "other" },
      { allocations: [40, 60] },
      { flag: "other" },
      { treatment: "control" },
    ]) {
      expect(
        (
          await host.invoke({
            ...base,
            operation: "observeSplit",
            data: { ...split, ...changed },
          })
        ).kind,
      ).not.toBe("ok");
    }
    expect(
      (
        await host.invoke({
          ...base,
          operation: "observe",
          data: {
            experiment: split.experiment,
            operationId: split.operationId,
          },
        })
      ).kind,
    ).toBe("ok");
    expect(
      (
        await host.invoke({
          ...base,
          operation: "observeEnd",
          data: {
            experiment: split.experiment,
            operationId: split.operationId,
          },
        })
      ).kind,
    ).toBe("hold");
    const end = { experiment: split.experiment, operationId: "end" };
    expect(
      await host.invoke({ ...base, operation: "end", data: end }),
    ).toMatchObject({
      kind: "hold",
      reason: "timeout",
      effectMayHaveHappened: true,
    });
    expect(
      await host.invoke({ ...base, operation: "observeEnd", data: end }),
    ).toMatchObject({
      kind: "ok",
      data: { ...end, state: "ended" },
    });
    expect(
      await host.invoke({ ...base, operation: "observeSplit", data: split }),
    ).toMatchObject({ kind: "hold", effectMayHaveHappened: false });
    expect(
      (
        await host.invoke({
          ...base,
          operation: "observe",
          data: {
            experiment: split.experiment,
            operationId: split.operationId,
          },
        })
      ).kind,
    ).toBe("ok");
    const next = { ...split, operationId: "next", allocations: [60, 40] };
    expect(
      await host.invoke({
        ...base,
        operation: "configureSplit",
        data: next,
        experimentHistory: { kind: "known", unresolved: [] },
      }),
    ).toMatchObject({
      kind: "hold",
      reason: "timeout",
      effectMayHaveHappened: true,
    });
    expect(
      (await host.invoke({ ...base, operation: "observeSplit", data: next }))
        .kind,
    ).toBe("ok");
    expect(
      await host.invoke({ ...base, operation: "observeEnd", data: end }),
    ).toMatchObject({ kind: "hold", effectMayHaveHappened: false });
    expect(
      (await host.invoke({ ...base, operation: "observe", data: end })).kind,
    ).toBe("ok");
    expect(
      (
        await host.invoke({
          ...base,
          operation: "observeEnd",
          data: { ...end, operationId: "missing" },
        })
      ).kind,
    ).toBe("hold");
  });
}

test("disk state survives a new instance and corrupt state is refused", async () => {
  const directory = await mkdtemp(
    join(tmpdir(), "quatilo-experiment-restart-"),
  );
  folders.push(directory);
  const configure = {
    operation: "configure" as const,
    experiment: "checkout",
    operationId: "first",
    variants: ["control", "candidate"],
  };
  const now = "2026-12-12T00:00:00Z";
  expect(
    await createDiskExperimentSimulator(directory).invoke(configure, now),
  ).not.toBeNull();
  expect(
    await createDiskExperimentSimulator(directory).invoke(
      { operation: "observe", experiment: "checkout", operationId: "first" },
      now,
    ),
  ).toMatchObject({ state: "applied", operationId: "first" });
  await writeFile(join(directory, "state.json"), "{broken");
  expect(
    await createDiskExperimentSimulator(directory).invoke(configure, now),
  ).toBeNull();
  await writeFile(
    join(directory, "state.json"),
    JSON.stringify({
      operations: [
        {
          experiment: "checkout",
          operationId: "one",
          variants: ["duplicate", "duplicate"],
          observedAt: now,
        },
      ],
    }),
  );
  expect(
    await createDiskExperimentSimulator(directory).invoke(configure, now),
  ).toBeNull();
  expect(
    await createDiskExperimentSimulator(join(directory, "missing")).invoke(
      configure,
      now,
    ),
  ).toBeNull();
  await writeFile(join(directory, "lock"), "not a directory");
  expect(
    await createDiskExperimentSimulator(directory).invoke(configure, now),
  ).toBeNull();
  const unwritable = await mkdtemp(join(tmpdir(), "quatilo-experiment-write-"));
  folders.push(unwritable);
  await mkdir(join(unwritable, "state.tmp"));
  expect(
    await createDiskExperimentSimulator(unwritable).invoke(configure, now),
  ).toBeNull();
});

test("disk restores legacy and split operations across restarts", async () => {
  const directory = await mkdtemp(
    join(tmpdir(), "quatilo-experiment-upgrade-"),
  );
  folders.push(directory);
  const now = "2026-12-12T00:00:00Z";
  await writeFile(
    join(directory, "state.json"),
    JSON.stringify({
      operations: [
        {
          experiment: "legacy",
          operationId: "legacy-configure",
          variants: ["control", "candidate"],
          observedAt: now,
        },
      ],
    }),
  );
  const simulator = () => createDiskExperimentSimulator(directory);
  expect(
    await simulator().invoke(
      {
        operation: "observe",
        experiment: "legacy",
        operationId: "legacy-configure",
      },
      now,
    ),
  ).toMatchObject({ state: "applied", variants: ["control", "candidate"] });
  const split = {
    operation: "configureSplit" as const,
    experiment: "checkout",
    operationId: "split",
    variants: ["control", "treatment"],
    allocations: [30, 70],
    flag: "checkout",
    treatment: "treatment",
  };
  expect(await simulator().invoke(split, now)).toMatchObject({
    state: "applied",
  });
  expect(
    await simulator().invoke(
      {
        operation: "assignSplit",
        experiment: "checkout",
        subject: "person",
      },
      now,
    ),
  ).toMatchObject({ operationId: "split", allocations: [30, 70] });
  const end = {
    operation: "end" as const,
    experiment: "checkout",
    operationId: "end",
  };
  expect(await simulator().invoke(end, now)).toMatchObject({ state: "ended" });
  expect(
    await simulator().invoke(
      {
        operation: "observe",
        experiment: "checkout",
        operationId: "end",
      },
      now,
    ),
  ).toMatchObject({ state: "ended" });
  expect(
    await simulator().invoke(
      { ...split, operationId: "next", allocations: [50, 50] },
      now,
    ),
  ).toMatchObject({ state: "applied" });
  const missingEnd = {
    operation: "end" as const,
    experiment: "missing",
    operationId: "missing-end",
  };
  const stateBefore = await readFile(join(directory, "state.json"), "utf8");
  expect(await simulator().invoke(missingEnd, now)).toBeNull();
  expect(await readFile(join(directory, "state.json"), "utf8")).toBe(
    stateBefore,
  );
  expect(
    await simulator().invoke(
      {
        operation: "observe",
        experiment: "missing",
        operationId: "missing-end",
      },
      now,
    ),
  ).toBeNull();
  expect(
    await simulator().invoke(
      { ...split, experiment: "missing", operationId: "not-yet" },
      now,
    ),
  ).toMatchObject({ state: "applied" });
  await writeFile(
    join(directory, "state.json"),
    JSON.stringify({
      operations: [
        {
          kind: "end",
          experiment: "uncertain",
          operationId: "previous-end",
          state: "unknown",
          observedAt: now,
        },
      ],
    }),
  );
  expect(
    await simulator().invoke({ ...missingEnd, experiment: "uncertain" }, now),
  ).toMatchObject({ state: "unknown" });
  expect(
    await simulator().invoke(
      { ...split, experiment: "uncertain", operationId: "uncertain-split" },
      now,
    ),
  ).toBeNull();
  await writeFile(
    join(directory, "state.json"),
    JSON.stringify({
      operations: [
        {
          experiment: "checkout",
          operationId: "broken",
          variants: ["control", "treatment"],
          allocations: [50, 49],
          flag: "checkout",
          treatment: "treatment",
          observedAt: now,
        },
      ],
    }),
  );
  expect(await simulator().invoke(split, now)).toBeNull();
});

test("provider rejects a relative data directory", async () => {
  const previous = process.env.EXPERIMENTS_DIRECTORY;
  process.env.EXPERIMENTS_DIRECTORY = "relative-data";
  try {
    await expect(
      diskPlugin({
        capability: "experiments",
        version: 1,
        operation: "configure",
        data: {
          experiment: "checkout",
          operationId: "first",
          variants: ["control", "candidate"],
        },
      }),
    ).rejects.toThrow();
  } finally {
    if (previous === undefined) delete process.env.EXPERIMENTS_DIRECTORY;
    else process.env.EXPERIMENTS_DIRECTORY = previous;
  }
});

test("experiment host holds missing, failed, timed out and unknown observations", async () => {
  const root = await mkdtemp(join(tmpdir(), "quatilo-experiment-failures-"));
  folders.push(root);
  const plugin = join(root, "node_modules", "bad-experiment");
  await mkdir(plugin, { recursive: true });
  await mkdir(join(root, "plugins"), { recursive: true });
  await writeFile(
    join(plugin, "package.json"),
    JSON.stringify({
      type: "module",
      quatilo: {
        capability: "experiments",
        version: 1,
        variables: [],
        entry: "index.js",
      },
    }),
  );
  await writeFile(
    join(plugin, "index.js"),
    `export default async request => {
      if (request.operation === "manifest") return {...request, data: null};
      if (request.data.subject === "timeout") return new Promise(() => {});
      if (request.data.subject === "error") throw new Error("failure");
      if (request.data.subject === "missing") return null;
      if (request.data.subject === "invalid") return {...request, data: {}};
      return {...request, data: {...request.data, variant: "control",
        state: request.data.subject === "unknown" ? "unknown" : "applied",
        observedAt: request.data.subject === "stale" ? "2020-01-01T00:00:00Z" : "2026-12-12T00:00:00Z"}};
    }`,
  );
  await writeFile(
    join(root, "plugins", "plugins.yaml"),
    `version: 1\nplugins:\n  - capability: experiments\n    package: bad-experiment\n    version: 1\n    variables: []\n    timeoutMs: ${faultFixtureTimeoutMs}\n`,
  );
  const host = await createCapabilityPlugins(
    root,
    {},
    {
      now: () => "2026-12-12T00:00:00Z",
    },
  );
  for (const [subject, reason] of [
    ["timeout", "timeout"],
    ["error", "failed"],
    ["missing", "invalid-response"],
    ["invalid", "invalid-response"],
    ["unknown", "unknown"],
    ["stale", "stale"],
  ] as const) {
    const result = await host.invoke({
      capability: "experiments",
      operation: "assign",
      data: {
        experiment: "checkout",
        subject,
        variants: ["control", "candidate"],
      },
      now: "2026-12-12T00:00:00Z",
      maxAgeMs: 1000,
    });
    expect(result).toMatchObject({ kind: "hold", reason });
  }
  expect(
    (
      await host.invoke({
        capability: "experiments",
        operation: "assign",
        data: {
          experiment: "checkout",
          subject: "healthy",
          variants: ["control", "candidate"],
        },
        now: "2026-12-12T00:00:00Z",
        maxAgeMs: 1000,
      })
    ).kind,
  ).toBe("ok");
});

experimentSimulatorContract(async () => {
  const directory = await mkdtemp(join(tmpdir(), "quatilo-experiment-mock-"));
  folders.push(directory);
  return createExperimentServiceMock(directory);
});

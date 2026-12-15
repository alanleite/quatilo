import { expect, test } from "bun:test";
import { createFakeLocalControl } from "@quatilo/runner-control/testing";
import { createFakeRunnerControl } from "../../src/testing/runner-control.fake";
import { createSupervisor } from "../../src/adapters/supervisor";
import { holdRunner } from "../../src/app/hold-runner";

async function fixture(
  options: Readonly<{
    drain?: boolean;
    pid?: number;
    definitions?: boolean;
    legacy?: boolean;
  }> = {},
) {
  const path = `/synthetic/control-${crypto.randomUUID()}`;
  const server = createFakeLocalControl();
  const control = createFakeRunnerControl();
  const states = new Map([
    ["runner.service", true],
    ["studio.service", true],
  ]);
  const actions: string[] = [];
  let drained = false;
  const listen = () =>
    server.listen(
      path,
      (mode) => {
        actions.push(mode);
        if (mode === "hold" && options.drain !== false) drained = true;
      },
      () => (drained ? "drained" : "active"),
    );
  if (!options.legacy) await listen();
  const supervisor = createSupervisor({
    manager: "systemd",
    runner: { unit: { name: "runner.service" }, control: path },
    services: [{ name: "studio.service" }],
    control,
    holdRunner,
    report: (message) => actions.push(message),
    probe: async () => true,
    verifyDefinitions: async () => options.definitions !== false,
    wait: async () => false,
    command: async (argv) => {
      const action = argv[2];
      const unit = argv[3];
      if (action === "show") {
        const running = states.get(unit);
        return {
          code: 0,
          output: `LoadState=loaded\nActiveState=${running ? "active" : "inactive"}\nMainPID=${running ? (options.pid ?? process.pid) : 0}\n`,
        };
      }
      if (action === "stop") {
        states.set(unit, false);
        if (unit === "runner.service") await server.close();
        return { code: 0, output: "" };
      }
      if (action === "start") {
        states.set(unit, true);
        if (unit === "runner.service") {
          drained = false;
          await listen();
        }
        return { code: 0, output: "" };
      }
      return { code: 1, output: "" };
    },
  });
  return { supervisor, control, server, path, actions, states };
}

test("a managed Runner drains before its service stops and starts after the fence clears", async () => {
  const h = await fixture();
  const token = "a".repeat(64);
  try {
    expect(
      await h.supervisor.stopRunner({
        force: false,
        rollback: false,
        fenceToken: token,
      }),
    ).toBe("stopped");
    expect(h.actions).toEqual(["hold"]);
    expect(await h.control.fence(h.path, { action: "read" })).toBe("held");
    expect(await h.supervisor.stopServices()).toBe(true);
    expect(await h.supervisor.start()).toBe(true);
    expect(await h.control.fence(h.path, { action: "read" })).toBe("clear");
    expect(await h.supervisor.healthy()).toBe(true);
  } finally {
    await h.server.close();
  }
});

test("a Runner socket with a different supervisor PID is never stopped", async () => {
  const h = await fixture({ pid: process.pid + 1 });
  try {
    expect(
      await h.supervisor.stopRunner({
        force: false,
        rollback: false,
        fenceToken: "a".repeat(64),
      }),
    ).toBe("failed");
    expect(h.states.get("runner.service")).toBe(true);
    expect(h.actions).toEqual([]);
  } finally {
    await h.server.close();
  }
});

test("unverified service definitions are refused before stopping anything", async () => {
  const h = await fixture({ definitions: false });
  try {
    expect(
      await h.supervisor.stopRunner({
        force: true,
        rollback: false,
        fenceToken: "a".repeat(64),
      }),
    ).toBe("failed");
    expect(h.states.get("runner.service")).toBe(true);
    expect(h.actions).toEqual([]);
  } finally {
    await h.server.close();
  }
});

test("rollback timeout does not signal or stop an active Runner", async () => {
  const h = await fixture({ drain: false });
  try {
    expect(
      await h.supervisor.stopRunner({
        force: false,
        rollback: true,
        fenceToken: "a".repeat(64),
      }),
    ).toBe("timeout");
    expect(h.states.get("runner.service")).toBe(true);
    expect(h.actions).toEqual(["hold"]);
    expect(await h.control.fence(h.path, { action: "read" })).toBe("held");
    await h.control.fence(h.path, { action: "release", token: "a".repeat(64) });
  } finally {
    await h.server.close();
  }
});

test("force records and requests cancellation before stopping the Runner", async () => {
  const h = await fixture();
  try {
    expect(
      await h.supervisor.stopRunner({
        force: true,
        rollback: false,
        fenceToken: "a".repeat(64),
      }),
    ).toBe("stopped");
    expect(h.actions).toEqual([
      "forced upgrade: cancelling local Runner attempts",
      "force",
    ]);
    await h.control.fence(h.path, { action: "release", token: "a".repeat(64) });
  } finally {
    await h.server.close();
  }
});

test("a legacy Runner requires force and records its reason before stopping", async () => {
  const h = await fixture({ legacy: true });
  const token = "a".repeat(64);
  try {
    expect(
      await h.supervisor.stopRunner({
        force: false,
        rollback: false,
        fenceToken: token,
      }),
    ).toBe("unsupported");
    expect(h.states.get("runner.service")).toBe(true);
    expect(
      await h.supervisor.stopRunner({
        force: true,
        rollback: false,
        fenceToken: token,
      }),
    ).toBe("stopped");
    expect(h.actions).toEqual([
      "forced upgrade: cancelling local Runner attempts",
    ]);
    expect(await h.control.fence(h.path, { action: "release", token })).toBe(
      "clear",
    );
  } finally {
    await h.server.close();
  }
});

test("launchd bootout and bootstrap operate on only the configured labels", async () => {
  const domain = `gui/${process.getuid?.()}`;
  const states = new Map([["dev.quatilo.synthetic", true]]);
  const calls: string[][] = [];
  const supervisor = createSupervisor({
    manager: "launchd",
    domain,
    services: [
      { name: "dev.quatilo.synthetic", definition: "/private/synthetic.plist" },
    ],
    control: createFakeRunnerControl(),
    holdRunner,
    report: () => {},
    probe: async () => true,
    verifyDefinitions: async () => true,
    command: async (argv) => {
      calls.push([...argv]);
      if (argv[0] === "plutil")
        return { code: 0, output: "dev.quatilo.synthetic\n" };
      if (argv[1] === "print" && argv[2] === domain)
        return { code: 0, output: "" };
      if (argv[1] === "print")
        return states.get("dev.quatilo.synthetic")
          ? { code: 0, output: `state = running\npid = ${process.pid}\n` }
          : { code: 113, output: "" };
      if (argv[1] === "bootout") {
        states.set("dev.quatilo.synthetic", false);
        return { code: 0, output: "" };
      }
      if (argv[1] === "bootstrap") {
        states.set("dev.quatilo.synthetic", true);
        return { code: 0, output: "" };
      }
      if (argv[1] === "kickstart") return { code: 0, output: "" };
      return { code: 1, output: "" };
    },
  });
  expect(
    await supervisor.stopRunner({
      force: false,
      rollback: false,
      fenceToken: "a".repeat(64),
    }),
  ).toBe("stopped");
  expect(await supervisor.stopServices()).toBe(true);
  expect(await supervisor.start()).toBe(true);
  expect(await supervisor.healthy()).toBe(true);
  expect(calls).toContainEqual([
    "launchctl",
    "bootout",
    `${domain}/dev.quatilo.synthetic`,
  ]);
  expect(calls).toContainEqual([
    "launchctl",
    "bootstrap",
    domain,
    "/private/synthetic.plist",
  ]);
});

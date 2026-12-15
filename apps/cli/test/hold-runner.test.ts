import { expect, test } from "bun:test";
import { holdRunner } from "../src/app/hold-runner";
import type { RunnerControl } from "../src/ports";

function setup(states: readonly string[]) {
  const calls: string[] = [];
  const pending = [...states];
  const control: RunnerControl = {
    async pid() {
      calls.push("pid");
      return 42;
    },
    async request(_path, action) {
      calls.push(action);
      if (action === "probe") return "ready";
      if (action === "hold") return "draining";
      if (action === "status")
        return (pending.shift() ?? "active") as
          | "active"
          | "drained"
          | "fenced"
          | "unavailable";
      return "unavailable";
    },
    async fence(_path, request) {
      calls.push(request.action);
      return request.action === "acquire" ? "held" : "unavailable";
    },
  };
  return { control, calls };
}

const input = { path: "/private/control", token: "a".repeat(64), pid: 42 };

test("fences before requesting hold and waits for active work", async () => {
  const h = setup(["active", "active", "active", "drained"]);
  expect(await holdRunner(h.control, input, async () => true)).toEqual({
    kind: "held",
  });
  expect(h.calls).toEqual([
    "probe",
    "pid",
    "status",
    "acquire",
    "status",
    "pid",
    "hold",
    "status",
    "status",
    "pid",
  ]);
});

test("legacy and unavailable controls are refused without a fence", async () => {
  const h = setup(["unavailable"]);
  expect(await holdRunner(h.control, input, async () => true)).toEqual({
    kind: "unsupported",
  });
  expect(h.calls).toEqual(["probe", "pid", "status"]);
});

test("a previously fenced runner is not treated as a legacy runner", async () => {
  const h = setup(["fenced"]);
  expect(await holdRunner(h.control, input, async () => true)).toEqual({
    kind: "blocked",
    reason: "runner state is not active",
  });
  expect(h.calls).toEqual(["probe", "pid", "status"]);
});

test("a restarted runner or a timeout leaves its fence in place", async () => {
  const restarted = setup(["active", "active", "fenced"]);
  expect(await holdRunner(restarted.control, input, async () => true)).toEqual({
    kind: "blocked",
    reason: "runner restarted while draining",
  });
  expect(restarted.calls).not.toContain("release");
  const timeout = setup(["active", "active", "active"]);
  expect(await holdRunner(timeout.control, input, async () => false)).toEqual({
    kind: "blocked",
    reason: "runner drain timed out",
  });
  expect(timeout.calls).not.toContain("release");
});

test("a restart after fencing and before hold is not mistaken for a drain", async () => {
  const h = setup(["active", "fenced"]);
  expect(await holdRunner(h.control, input, async () => true)).toEqual({
    kind: "blocked",
    reason: "runner restarted while draining",
  });
  expect(h.calls).toEqual(["probe", "pid", "status", "acquire", "status"]);
});

test("an unacknowledged hold never removes an acquired fence", async () => {
  const h = setup(["active", "active"]);
  const control: RunnerControl = {
    ...h.control,
    async request(path, action) {
      if (action === "hold") return "unavailable";
      return h.control.request(path, action);
    },
  };
  expect(await holdRunner(control, input, async () => true)).toEqual({
    kind: "blocked",
    reason: "runner hold was not acknowledged",
  });
  expect(h.calls).toContain("acquire");
  expect(h.calls).not.toContain("release");
});

test("a retry can reuse only the fence recorded in its journal", async () => {
  const h = setup(["active", "active", "drained"]);
  const control: RunnerControl = {
    ...h.control,
    async fence(path, request) {
      if (request.action === "acquire") return "unavailable";
      if (request.action === "check" && request.token === input.token)
        return "held";
      return h.control.fence(path, request);
    },
  };
  expect(await holdRunner(control, input, async () => true)).toEqual({
    kind: "held",
  });
});

test("does not drain a socket belonging to a different supervised Runner", async () => {
  const h = setup(["active"]);
  expect(
    await holdRunner(
      { ...h.control, pid: async () => 99 },
      input,
      async () => true,
    ),
  ).toEqual({
    kind: "blocked",
    reason: "Runner control does not match the supervised process",
  });
  expect(h.calls).not.toContain("acquire");
});

test("does not confirm drain if the socket changes process", async () => {
  const h = setup(["active", "active", "drained"]);
  let calls = 0;
  expect(
    await holdRunner(
      { ...h.control, pid: async () => (++calls < 3 ? 42 : 99) },
      input,
      async () => true,
    ),
  ).toEqual({ kind: "blocked", reason: "runner restarted while draining" });
  expect(h.calls).not.toContain("release");
});

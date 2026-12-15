// A place under the limit (US6, FR-007, FR-035): a run waits for one, its
// timeout and duration start once it has one, a cancel while waiting starts
// nothing, subagents never take a place, and the place is always released.
import { describe, expect, test } from "bun:test";
import type { RunPorts } from "../../src/app/run-step.ts";
import { harness, makeRequest } from "./harness.ts";

describe("runStep: places under the limit", () => {
  test("a run waits for a place; its timeout and duration start when it has one", async () => {
    const h = harness({
      request: makeRequest({ session: { timeoutSeconds: 5 } }),
      config: { runsAtOnce: 1 },
    });
    const holder = await h.folders.holdInAnotherProcess();
    const running = h.run();
    await Bun.sleep(5);
    expect(h.eventTypes()).toEqual(["run.validated", "run.waiting-for-place"]);
    // A minute passes while it waits: more than its whole timeout.
    h.clock.advance(60_000);
    await holder.kill();
    const end = await running;
    expect(h.exit(end)).toBe(0);
    expect(h.result().outcome).toBe("succeeded");
    expect(h.result().durationMs).toBeLessThan(5000);
    expect(h.eventsOf("run.place-taken")).toEqual([
      expect.objectContaining({ place: 0 }),
    ]);
    expect(h.folders.held()).toBe(0);
  });

  test("a cancel while waiting writes interrupted and starts nothing", async () => {
    const h = harness({ config: { runsAtOnce: 1 } });
    const holder = await h.folders.holdInAnotherProcess();
    const running = h.run();
    await Bun.sleep(5);
    h.cancel();
    const end = await running;
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "interrupted",
      diagnostic: "cancelled",
      output: null,
      usage: null,
      evidence: null,
      durationMs: 0,
    });
    expect(h.folders.names()).toEqual([]);
    expect(h.containers.started()).toEqual([]);
    expect(h.folders.held()).toBe(1);
    await holder.kill();
    expect(h.folders.held()).toBe(0);
  });

  test("a container of the run's name made by another command during the wait: refused, exit 2, nothing started", async () => {
    const h = harness({ config: { runsAtOnce: 1 } });
    const holder = await h.folders.holdInAnotherProcess();
    let waited = false;
    const running = h.run(
      (p): RunPorts => ({
        ...p,
        containers: {
          ...p.containers,
          list: async (name) => (waited ? [name] : p.containers.list(name)),
        },
      }),
    );
    await Bun.sleep(5);
    expect(h.eventTypes()).toEqual(["run.validated", "run.waiting-for-place"]);
    waited = true;
    await holder.kill();
    const end = await running;
    expect(h.exit(end)).toBe(2);
    expect(end).toEqual({
      kind: "refused",
      problems: [`the container ${h.container} already exists`],
    });
    expect(h.work.results()).toEqual([]);
    expect(h.containers.started()).toEqual([]);
    expect(h.folders.names()).toEqual([]);
    expect(h.folders.held()).toBe(0);
  });

  test("subagents never take a place: three children run under a limit of one", async () => {
    const h = harness({ config: { runsAtOnce: 1 } });
    const held: number[] = [];
    h.onSnapshot((call) => {
      held.push(h.folders.held());
      if (call !== 1) return;
      for (const child of ["child-a", "child-b", "child-c"])
        h.agent.addSession(child, h.mainId(), "busy");
    });
    h.onSnapshot((call) => {
      if (call === 3)
        for (const child of ["child-a", "child-b", "child-c"])
          h.agent.setState(child, "idle");
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(0);
    expect(new Set(held)).toEqual(new Set([1]));
    expect((await h.evidence()).sessions).toHaveLength(4);
    expect(h.folders.held()).toBe(0);
  });

  test("a run that waited takes the place another run released", async () => {
    const first = harness({ config: { runsAtOnce: 1 } });
    const h = harness({
      request: makeRequest({ runId: "run-second" }),
      config: { runsAtOnce: 1 },
    });
    // Two commands on one runs folder: the second shares the first's places.
    const shared = first.folders.another();
    const log: string[] = [];
    const logged =
      (label: string) =>
      (p: RunPorts): RunPorts => ({
        ...p,
        runEvents: {
          emit: async (event) => {
            log.push(`${label}:${event.type}`);
            await p.runEvents.emit(event);
          },
        },
      });
    const firstEnd = first.run(logged("first"));
    const secondEnd = h.run((p) => ({
      ...logged("second")(p),
      runFolders: shared,
    }));
    expect(first.exit(await firstEnd)).toBe(0);
    expect(h.exit(await secondEnd)).toBe(0);
    expect(log.indexOf("first:run.finished")).toBeLessThan(
      log.indexOf("second:run.place-taken"),
    );
    expect(first.folders.held()).toBe(0);
    expect(first.folders.names()).toEqual([]);
  });

  test("places that cannot be written: runner-failed, a result written, nothing started or left", async () => {
    const h = harness();
    h.folders.fail("place");
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "runner-failed",
      output: null,
      usage: null,
      evidence: null,
      durationMs: 0,
    });
    expect(h.containers.started()).toEqual([]);
    expect(h.folders.names()).toEqual([]);
    expect(h.folders.held()).toBe(0);
    expect(h.eventTypes()).toEqual([
      "run.validated",
      "run.waiting-for-place",
      "run.finished",
    ]);
  });

  test("the place is released on every path, a failed one included", async () => {
    const h = harness({ plantInputs: false });
    await h.run();
    expect(h.result().diagnostic).toBe("content-missing");
    expect(h.folders.held()).toBe(0);
  });
});

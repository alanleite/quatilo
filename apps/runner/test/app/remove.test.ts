// Removing the container and proving it gone (FR-029, CI-004, SC-006):
// anything but an empty listing is lost with container-not-removed, whatever
// else happened, after a timeout and a cancel too.
import { describe, expect, test } from "bun:test";
import type { RunPorts } from "../../src/app/run-step.ts";
import { type Harness, harness, makeRequest, writesOutput } from "./harness.ts";

const notRemoved = (h: Harness) => {
  expect(h.result()).toMatchObject({
    outcome: "lost",
    diagnostic: "container-not-removed",
    output: null,
  });
  expect(h.eventsOf("run.container-removed")).toEqual([
    expect.objectContaining({ gone: false }),
  ]);
  // The output is never collected while the container may still change it.
  expect(h.eventTypes()).not.toContain("run.output-collected");
  expect(h.folders.held()).toBe(0);
};

/** Docker says it removed the container, which is still listed. */
const removeLies = (p: RunPorts): RunPorts => ({
  ...p,
  containers: { ...p.containers, remove: async () => "removed" },
});

describe("runStep: remove and prove absence", () => {
  test("a removal that fails gives container-not-removed", async () => {
    const h = harness();
    writesOutput(h);
    h.containers.failRemove(h.container);
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    notRemoved(h);
  });

  test("a listing that still shows the container gives container-not-removed", async () => {
    const h = harness();
    writesOutput(h);
    await h.run(removeLies);
    notRemoved(h);
  });

  test("a listing that fails gives container-not-removed", async () => {
    const h = harness();
    writesOutput(h);
    h.onSnapshot((call) => {
      if (call === 1) h.containers.failList();
    });
    await h.run();
    notRemoved(h);
  });

  test("after a timeout too", async () => {
    const h = harness({
      request: makeRequest({ session: { skill: "wait", timeoutSeconds: 5 } }),
    });
    h.containers.failRemove(h.container);
    await h.run();
    notRemoved(h);
  });

  test("after a cancel too", async () => {
    const h = harness({ request: makeRequest({ session: { skill: "wait" } }) });
    h.onSnapshot((call) => {
      if (call === 2) h.cancel();
    });
    await h.run(removeLies);
    notRemoved(h);
  });
});

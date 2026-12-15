// Before anything starts (FR-004 to FR-006): an invalid request, or a run
// folder or container already taken, takes no place, creates nothing, writes
// no result and exits 2.
import { describe, expect, test } from "bun:test";
import { runLayout } from "../../src/domain/layout.ts";
import type { StepRequest } from "../../src/domain/request.ts";
import { testSpec } from "../fixtures/requests.ts";
import { type Harness, harness, makeRequest } from "./harness.ts";

const startedNothing = (h: Harness) => {
  expect(h.takePlaceCalls()).toBe(0);
  expect(h.events.emitted()).toEqual([]);
  expect(h.containers.started()).toEqual([]);
  expect(h.work.resultText()).toBeNull();
  expect(h.agent.sends()).toBe(0);
};

describe("runStep: validation", () => {
  test("an invalid request is refused with every problem, exit 2", async () => {
    const bad = {
      ...makeRequest(),
      runId: "Not Safe",
      attempt: 0,
    } as unknown as StepRequest;
    const h = harness({ request: bad });
    const end = await h.run();
    expect(end.kind).toBe("refused");
    if (end.kind !== "refused") return;
    expect(end.problems.some((p) => p.includes("runId"))).toBe(true);
    expect(end.problems.some((p) => p.includes("attempt"))).toBe(true);
    expect(h.exit(end)).toBe(2);
    startedNothing(h);
    expect(h.folders.names()).toEqual([]);
  });

  test("a timeout above the configured ceiling is refused, exit 2", async () => {
    const h = harness({
      request: makeRequest({ session: { timeoutSeconds: 3601 } }),
      config: { timeoutCeilingSeconds: 3600 },
    });
    const end = await h.run();
    expect(h.exit(end)).toBe(2);
    startedNothing(h);
  });

  test("an existing run folder is refused and left untouched, exit 2", async () => {
    const h = harness();
    const other = h.folders.another();
    const created = await other.create(
      h.name,
      runLayout(h.request),
      h.store.store.read,
    );
    expect(created.kind).toBe("created");
    const end = await h.run();
    expect(end).toEqual({
      kind: "refused",
      problems: ["the run folder /runs/run-7f3a-1 already exists"],
    });
    expect(h.exit(end)).toBe(2);
    startedNothing(h);
    expect(h.folders.names()).toEqual([h.name]);
    expect(h.folders.fileText(h.name, "versions/brief/brief.md")).toBe(
      "# Brief\n",
    );
  });

  test("an existing container is refused and left running, exit 2", async () => {
    const h = harness();
    const spec = testSpec({
      runId: h.request.runId,
      config: h.config,
      runFolder: "/runs/other",
      workspace: "/ws",
    });
    expect((await h.containers.containers.start(spec)).kind).toBe("started");
    const before = h.containers.started().length;
    const end = await h.run();
    expect(end).toEqual({
      kind: "refused",
      problems: ["the container quatilo-run-run-7f3a-1 already exists"],
    });
    expect(h.takePlaceCalls()).toBe(0);
    expect(h.containers.started().length).toBe(before);
    expect(await h.containers.containers.list(h.container)).toEqual([
      h.container,
    ]);
    expect(h.work.resultText()).toBeNull();
  });

  test("a container check Docker does not answer is left to the start, which gives container-failed", async () => {
    const h = harness();
    h.containers.dockerDown();
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "container-failed",
      output: null,
    });
    expect(h.takePlaceCalls()).toBe(1);
    expect(h.folders.names()).toEqual([]);
    expect(h.folders.held()).toBe(0);
  });
});

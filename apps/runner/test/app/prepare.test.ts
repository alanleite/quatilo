// Preparing the run folder (FR-008 to FR-010, CI-007): every input file from
// the store at its path, the person's input, and content that is missing or
// does not match its hash failing the run before any container.
import { describe, expect, test } from "bun:test";
import type { RunPorts } from "../../src/app/run-step.ts";
import { harness, hashOf, inputFiles, makeRequest } from "./harness.ts";

describe("runStep: prepare", () => {
  test("writes every input file from the store at its path, and the input, before the container starts", async () => {
    const h = harness();
    let seen: Record<string, string | null> = {};
    const end = await h.run(
      (p): RunPorts => ({
        ...p,
        containers: {
          ...p.containers,
          start: (spec) => {
            seen = {
              brief: h.folders.fileText(h.name, "versions/brief/brief.md"),
              flow: h.folders.fileText(
                h.name,
                "versions/brief/images/flow.png",
              ),
              notes: h.folders.fileText(h.name, "versions/notes/notes.txt"),
              input: h.folders.fileText(h.name, "input/input.json"),
            };
            return p.containers.start(spec);
          },
        },
      }),
    );
    expect(h.exit(end)).toBe(0);
    expect(seen).toEqual({
      brief: inputFiles["brief.md"],
      flow: inputFiles["images/flow.png"],
      notes: inputFiles["notes.txt"],
      input: JSON.stringify({ comment: "Keep the first release small." }),
    });
    expect(h.eventsOf("run.prepared")).toEqual([
      expect.objectContaining({ files: 3 }),
    ]);
  });

  test("a null input is written as null", async () => {
    const h = harness({ request: makeRequest({ input: null }), keep: true });
    await h.run();
    expect(h.folders.fileText(h.name, "input/input.json")).toBe("null");
  });

  test("content missing from the store gives content-missing, before any container", async () => {
    const h = harness({ plantInputs: false });
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "content-missing",
      output: null,
      usage: null,
      evidence: null,
    });
    expect(h.containers.started()).toEqual([]);
    expect(h.folders.names()).toEqual([]);
    expect(h.folders.held()).toBe(0);
  });

  test("content that does not match its hash gives content-mismatch, before any container", async () => {
    const h = harness();
    h.store.plant(
      hashOf(inputFiles["notes.txt"]),
      new TextEncoder().encode("tampered"),
    );
    const end = await h.run();
    expect(h.exit(end)).toBe(1);
    expect(h.result()).toMatchObject({
      outcome: "failed",
      diagnostic: "content-mismatch",
    });
    expect(h.containers.started()).toEqual([]);
    expect(h.folders.names()).toEqual([]);
    expect(h.eventTypes()).not.toContain("run.prepared");
  });
});

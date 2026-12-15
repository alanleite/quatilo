import { expect, test } from "bun:test";
import type { Artifact, Flow } from "../../src/domain/api.ts";
import { pathProgress } from "../../src/domain/cycle.ts";
import { resolveNavigation } from "../../src/domain/navigation.ts";

test("example navigation matches the change flow", async () => {
  const directory = new URL("../fixtures/example-change/", import.meta.url);
  const source = await Bun.file(
    new URL("studio-navigation.json", directory),
  ).text();
  const flow = Bun.YAML.parse(
    await Bun.file(new URL("change.yaml", directory)).text(),
  ) as Flow;
  const result = resolveNavigation(source, {
    flows: [{ ...flow, requires: [] }],
    refused: [],
  });
  expect(result.mode).toBe("cycle");
  if (result.mode !== "cycle") throw new Error(result.problems.join("; "));
  expect(result.navigation.pathRules?.map((entry) => entry.label)).toContain(
    "Refinement",
  );
  expect(result.navigation.attention?.map((entry) => entry.step)).toEqual([
    "refinement",
    "vision",
    "spec",
    "plan",
  ]);
  const artifact: Artifact = {
    id: "example-change-1",
    title: "Add a help page",
    createdAt: "2026-01-01T12:00:00Z",
    createdBy: "mina",
    flows: [{ id: flow.id, name: flow.name, finished: false }],
    flowRuns: [
      {
        id: "example-run-1",
        ordinal: 1,
        flow: { id: flow.id, name: flow.name, version: flow.version },
        state: "running",
        startedBy: "mina",
        startedAt: "2026-01-01T12:00:00Z",
        finishedAt: null,
        steps: flow.steps.map((step, index) => ({
          id: step.id,
          name: step.name,
          state: index === 0 ? "open" : "waiting",
          version: index === 0 ? 2 : null,
        })),
      },
    ],
  };
  const progress = pathProgress(
    result.navigation.pathRules ?? [],
    artifact,
    [],
  );
  expect(progress.find((entry) => entry.label === "Refinement")?.state).toBe(
    "current",
  );
  expect(progress.find((entry) => entry.label === "Plan")?.state).toBe(
    "waiting",
  );
  expect(
    progress.find((entry) => entry.label === "Docs and Status")?.state,
  ).toBe("unknown");
});

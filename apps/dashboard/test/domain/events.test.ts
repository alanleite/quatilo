import { describe, expect, test } from "bun:test";
import {
  eventFacetsOf,
  eventKeeps,
  isEventFiltering,
  noEventFilter,
} from "../../src/domain/events.ts";
import type { FactRow } from "../../src/domain/rows.ts";

const fact = (order: string, type: string, producer: string): FactRow => ({
  order,
  id: `id-${order}`,
  type,
  version: 1,
  time: "2026-12-07T10:00:00.000Z",
  producer,
  actorKind: "component",
  actorId: producer,
  artifact: null,
  artifactVersion: null,
  flowRun: null,
  causedBy: null,
  payload: {},
});

const facts = [
  fact("1", "run.validated", "runner"),
  fact("2", "run.finished", "runner"),
  fact("3", "run.finished", "runner"),
  fact("4", "version.approved", "studio"),
];

describe("events filter", () => {
  test("counts producers and types, most frequent first", () => {
    expect(eventFacetsOf(facts, noEventFilter)).toEqual({
      producers: [
        { id: "runner", count: 3 },
        { id: "studio", count: 1 },
      ],
      types: [
        { id: "run.finished", count: 2 },
        { id: "run.validated", count: 1 },
        { id: "version.approved", count: 1 },
      ],
    });
  });

  test("offers only the chosen producer's types", () => {
    expect(
      eventFacetsOf(facts, { producer: "studio", type: null }).types,
    ).toEqual([{ id: "version.approved", count: 1 }]);
  });

  test("keeps facts by producer and type, each optional", () => {
    const kept = (producer: string | null, type: string | null) =>
      facts
        .filter((f) => eventKeeps(f, { producer, type }))
        .map((f) => f.order);
    expect(kept(null, null)).toEqual(["1", "2", "3", "4"]);
    expect(kept("runner", null)).toEqual(["1", "2", "3"]);
    expect(kept(null, "run.finished")).toEqual(["2", "3"]);
    expect(kept("studio", "run.finished")).toEqual([]);
    expect(isEventFiltering(noEventFilter)).toBe(false);
    expect(isEventFiltering({ producer: null, type: "run.finished" })).toBe(
      true,
    );
  });
});

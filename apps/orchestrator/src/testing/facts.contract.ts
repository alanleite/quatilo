// The contract every Facts passes: the fake and the fact log's adapter. The
// Orchestrator's facts commit with their transaction; an artifact's facts,
// Studio's included, read back in order; the reader's first position is the
// last fact written before it.
import { describe, expect, test } from "bun:test";
import { type Event, isFactReadRefused } from "../domain/facts.ts";
import type { Facts } from "../ports.ts";
import { approvedChange, started, uuid } from "./fixtures.ts";

export type FactsHarness<Tx> = Readonly<{
  facts: Facts<Tx>;
  transaction: <T>(
    work: (tx: Tx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
  /** Writes other components' facts, as the fact log holds them. */
  seed: (events: readonly Event[]) => Promise<void>;
  seedRaw: (events: readonly Event[]) => Promise<void>;
}>;

export function factsContract<Tx>(
  name: string,
  setup: () => Promise<FactsHarness<Tx>>,
) {
  describe(`Facts contract: ${name}`, () => {
    const ofArtifact = (h: FactsHarness<Tx>, artifact: string) =>
      h.transaction(async (tx) => ({
        commit: false,
        result: await h.facts.ofArtifact(tx, artifact),
      }));

    test("an artifact's facts read back in order, Studio's and the Orchestrator's", async () => {
      const h = await setup();
      await h.seed(approvedChange("art-facts-1", "fr-facts-1"));
      const s = started("art-facts-1", "fr-facts-1");
      await h.transaction(async (tx) => {
        await h.facts.write(tx, s.facts);
        return { commit: true, result: null };
      });
      const read = await ofArtifact(h, "art-facts-1");
      if (isFactReadRefused(read)) throw new Error("expected valid facts");
      expect(read.at(-1)?.causedBy).toBe(uuid(1));
      expect(read[0]?.causedBy).toBeNull();
      expect(read.map((f) => f.type)).toEqual([
        "flow-run.started",
        "version.recorded",
        "version.approved",
        "step.finished",
        "version.recorded",
        "version.approved",
        "step.finished",
        "flow-run.finished",
        "execution-run.started",
      ]);
      expect(read.map((f) => f.order)).toEqual(
        read.map((f) => f.order).toSorted((a, b) => a - b),
      );
      expect(read[2]).toMatchObject({
        flowRun: "fr-facts-1",
        actorKind: "person",
        actorId: "ana",
        payload: { step: "spec", number: 1, counts: true },
      });
      expect(read.at(-1)?.id).toBe(String(s.facts[0]?.id));
      expect(await ofArtifact(h, "art-facts-none")).toEqual([]);
    });

    test("rolled back facts are not kept; a refused fact is a defect", async () => {
      const h = await setup();
      const s = started("art-facts-2");
      await h.transaction(async (tx) => {
        await h.facts.write(tx, s.facts);
        return { commit: false, result: null };
      });
      expect(await ofArtifact(h, "art-facts-2")).toEqual([]);
      await expect(
        h.transaction(async (tx) => {
          await h.facts.write(tx, [{ ...(s.facts[0] as Event), payload: {} }]);
          return { commit: true, result: null };
        }),
      ).rejects.toThrow();
    });

    test("a reader with no position starts after the last fact, and keeps its position", async () => {
      const h = await setup();
      await h.seed(approvedChange("art-facts-3", "fr-facts-3"));
      const first = await h.facts.startAtEnd("orchestrator-contract");
      expect(first).toBeGreaterThanOrEqual(8);
      await h.seed(
        approvedChange("art-facts-4", "fr-facts-4").map((e, i) => ({
          ...e,
          id: `20000000-0000-4000-8000-${(i + 1).toString(16).padStart(12, "0")}`,
        })),
      );
      expect(await h.facts.startAtEnd("orchestrator-contract")).toBe(first);
    });

    for (const [label, change, category] of [
      ["invalid payload", { payload: {} }, "invalid-payload"],
      ["unknown version", { version: 999 }, "unknown-version"],
    ] as const) {
      test(`refuses ${label} in an artifact's history`, async () => {
        const h = await setup();
        const event = approvedChange("art-invalid", "fr-invalid")[0] as Event;
        await h.seedRaw([{ ...event, ...change }]);
        const result = await ofArtifact(h, "art-invalid");
        expect(isFactReadRefused(result)).toBe(true);
        if (!isFactReadRefused(result)) throw new Error("expected refusal");
        expect(result.refusal.category).toBe(category);
        expect(result.fact.id).toBe(String(event.id));
      });
    }
  });
}

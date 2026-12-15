// The contract every Facts passes: the fake and the fact log's adapter.
// Studio's facts commit with their transaction, in order, and the contract
// refuses a malformed one.
import { describe, expect, test } from "bun:test";
import { startFlowRun } from "../domain/decisions.ts";
import { isRefusal } from "../domain/errors.ts";
import type { Facts } from "../ports.ts";
import { context, idea } from "./fixtures.ts";

export type FactsHarness<Tx> = Readonly<{
  facts: Facts<Tx>;
  transaction: <T>(
    work: (tx: Tx) => Promise<Readonly<{ commit: boolean; result: T }>>,
  ) => Promise<T>;
}>;

function started() {
  const s = startFlowRun(
    { artifact: null, flow: idea, person: "ana" },
    context(),
  );
  if (isRefusal(s)) throw new Error(s.message);
  return s;
}

export function factsContract<Tx>(
  name: string,
  setup: () => Promise<FactsHarness<Tx>>,
) {
  describe(`Facts contract: ${name}`, () => {
    test("facts commit with their transaction and read back in order", async () => {
      const h = await setup();
      const s = started();
      await h.transaction(async (tx) => {
        await h.facts.write(tx, s.facts);
        return { commit: true, result: null };
      });
      const read = await h.transaction(async (tx) => ({
        commit: false,
        result: await h.facts.ofFlowRun(tx, s.flowRun),
      }));
      expect(read).toEqual([
        { type: "flow-run.started", actorKind: "person", actorId: "ana" },
        { type: "version.recorded", actorKind: "person", actorId: "ana" },
      ]);
      const artifactFacts = await h.transaction(async (tx) => ({
        commit: false,
        result: await h.facts.ofArtifact(tx, s.artifact),
      }));
      expect(artifactFacts.map((fact) => fact.type)).toEqual([
        "flow-run.started",
        "version.recorded",
      ]);
    });

    test("rolled back facts are not kept", async () => {
      const h = await setup();
      const s = started();
      await h.transaction(async (tx) => {
        await h.facts.write(tx, s.facts);
        return { commit: false, result: null };
      });
      const read = await h.transaction(async (tx) => ({
        commit: false,
        result: await h.facts.ofFlowRun(tx, s.flowRun),
      }));
      expect(read).toEqual([]);
    });

    test("an approval whose actor is not a person is a defect", async () => {
      const h = await setup();
      const s = started();
      const forged = {
        ...s.facts[1],
        id: "20000000-0000-4000-8000-000000000001",
        type: "version.approved",
        actor: { kind: "component", id: "studio" },
        artifactVersion: `${s.flowRun}/describe/1`,
        payload: {
          step: "describe",
          number: 1,
          roles: [],
          counts: true,
          snapshot: {},
        },
      };
      await expect(
        h.transaction(async (tx) => {
          await h.facts.write(tx, [forged]);
          return { commit: true, result: null };
        }),
      ).rejects.toThrow();
    });
  });
}

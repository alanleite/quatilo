import { describe, expect, test } from "bun:test";
import { decideEnqueue } from "../../src/domain/items.ts";
import { sessionRunItem } from "../../src/testing/fixtures.ts";

describe("decideEnqueue (FR-003, FR-004)", () => {
  test("valid session.run items from Studio and the Orchestrator are accepted", () => {
    const a = sessionRunItem();
    const b = sessionRunItem({
      producer: "orchestrator",
      actor: { kind: "component", id: "orchestrator" },
    });
    expect(decideEnqueue([a, b])).toMatchObject({
      ok: true,
      items: [{ id: a.id }, { id: b.id }],
    });
  });

  test("one refused item refuses the call: a fact type, an invalid payload, another producer, a repeated id", () => {
    const fact = {
      id: crypto.randomUUID(),
      type: "version.approved",
      version: 1,
      time: "2026-12-07T12:00:00Z",
      producer: "studio",
      actor: { kind: "person", id: "ana" },
      artifact: "plan-1",
      artifactVersion: "run-1/plan/1",
      flowRun: "run-1",
      payload: {
        step: "plan",
        number: 1,
        roles: [],
        counts: true,
        snapshot: {},
      },
    };
    expect(decideEnqueue([sessionRunItem(), fact])).toMatchObject({
      ok: false,
      refusal: { category: "not-work" },
    });
    expect(decideEnqueue([sessionRunItem({ payload: {} })])).toMatchObject({
      ok: false,
      refusal: { category: "invalid-payload" },
    });
    expect(
      decideEnqueue([sessionRunItem({ producer: "runner" })]),
    ).toMatchObject({ ok: false, refusal: { category: "invalid-envelope" } });
    const one = sessionRunItem();
    expect(
      decideEnqueue([one, { ...one, id: (one.id as string).toUpperCase() }]),
    ).toMatchObject({
      ok: false,
      refusal: { category: "duplicate" },
    });
  });
});

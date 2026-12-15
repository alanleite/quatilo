import { describe, expect, test } from "bun:test";
import { decideWrite, duplicateRefusal } from "../../src/domain/write.ts";
import { sessionRun, versionApproved } from "../../src/testing/fixtures.ts";

function refusal(events: unknown[]) {
  const decision = decideWrite(events);
  if (decision.ok) throw new Error("expected a refusal");
  return decision.refusal;
}

describe("deciding a write (US1-5, US1-6, FR-009)", () => {
  test("valid facts are accepted in order", () => {
    const events = [versionApproved(), versionApproved()];
    const decision = decideWrite(events);
    expect(decision.ok).toBe(true);
    if (decision.ok)
      expect(decision.facts.map((fact) => fact.id)).toEqual(
        events.map((event) => event.id as string),
      );
  });

  test("an empty call is accepted with no facts", () => {
    expect(decideWrite([])).toEqual({ ok: true, facts: [] });
  });

  for (const [name, overrides, category] of [
    ["unknown type", { type: "plan.rejected" }, "unknown-type"],
    ["unknown version", { version: 2 }, "unknown-version"],
    [
      "owner other than Studio",
      { producer: "orchestrator" },
      "invalid-envelope",
    ],
    [
      "approval by an agent",
      { actor: { kind: "agent-session", id: "s" } },
      "invalid-envelope",
    ],
    ["unknown payload field", { payload: { note: "x" } }, "invalid-payload"],
  ] as const)
    test(`${name} refuses the call as ${category}`, () => {
      expect(refusal([versionApproved(overrides)]).category).toBe(category);
    });

  test("a work type is not a fact", () => {
    const event = sessionRun();
    expect(refusal([event])).toEqual({
      category: "not-a-fact",
      id: event.id as string,
      type: "session.run",
    });
  });

  test("one refused event refuses the whole call", () => {
    expect(
      refusal([
        versionApproved(),
        versionApproved({ version: 9 }),
        versionApproved(),
      ]).category,
    ).toBe("unknown-version");
  });

  test("two events with the same id, in any case, are a duplicate", () => {
    const event = versionApproved();
    expect(
      refusal([event, { ...event, id: (event.id as string).toUpperCase() }]),
    ).toEqual({
      category: "duplicate",
      id: (event.id as string).toUpperCase(),
      type: "version.approved",
    });
  });
});

describe("naming a duplicate the store found", () => {
  test("uses the id as the caller wrote it", () => {
    const event = versionApproved({ id: crypto.randomUUID().toUpperCase() });
    const decision = decideWrite([event]);
    if (!decision.ok) throw new Error("expected ok");
    expect(
      duplicateRefusal(decision.facts, (event.id as string).toLowerCase()),
    ).toEqual({
      category: "duplicate",
      id: event.id as string,
      type: "version.approved",
    });
  });

  test("keeps the store's id when no fact of the call matches", () => {
    expect(duplicateRefusal([], "abc")).toEqual({
      category: "duplicate",
      id: "abc",
      type: "",
    });
  });
});

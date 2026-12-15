// Archiving an artifact (specs/037-artifact-archive): Studio's
// `artifact.archived` and `artifact.unarchived` facts, written by a person;
// who and when are the envelope's actor and time.
import { describe, expect, test } from "bun:test";
import { validateEventForWrite } from "../src/index";
import { ids, type RawEvent } from "./fixtures";

const fact = (type: string): RawEvent => ({
  id: ids.sample,
  type,
  version: 1,
  time: "2026-12-10T12:00:00Z",
  producer: "studio",
  actor: { kind: "person", id: "ana" },
  artifact: "artifact-1",
  payload: {},
});

const categoryOf = (input: RawEvent) => {
  const result = validateEventForWrite(input);
  return result.ok ? "accepted" : result.refusal.category;
};

describe("artifact.archived and artifact.unarchived", () => {
  for (const type of ["artifact.archived", "artifact.unarchived"]) {
    test(`${type} with an empty payload is accepted`, () => {
      expect(categoryOf(fact(type))).toBe("accepted");
    });

    test(`${type} refuses a payload field it does not define`, () => {
      expect(categoryOf({ ...fact(type), payload: { reason: "old" } })).toBe(
        "invalid-payload",
      );
    });

    test(`${type} refuses a missing artifact`, () => {
      const { artifact: _, ...rest } = fact(type);
      expect(categoryOf(rest)).toBe("invalid-envelope");
    });

    test(`${type} refuses an actor that is not a person`, () => {
      expect(
        categoryOf({ ...fact(type), actor: { kind: "component", id: "x" } }),
      ).toBe("invalid-envelope");
    });

    test(`${type} refuses a missing payload`, () => {
      const { payload: _, ...rest } = fact(type);
      expect(categoryOf(rest)).toBe("invalid-payload");
    });
  }
});

import { describe, expect, test } from "bun:test";
import type { Refusal } from "../src/domain/refusal";
import { createRegistry } from "../src/domain/registry";
import { readEventWith } from "../src/domain/validate";
import { eventTypes, readEvent } from "../src/index";
import { sampleConverters, sampleRead, sampleType } from "./test-type";

const registry = createRegistry([sampleType()]);

function refusalOf(result: ReturnType<typeof readEventWith>): Refusal {
  if (result.ok)
    throw new Error(`expected a refusal, got ${JSON.stringify(result.event)}`);
  return result.refusal;
}

describe("conversion to the current version (US2 scenarios 1 and 2)", () => {
  for (const version of [1, 2] as const) {
    test(`version ${version} is read as version 3, with the envelope kept`, () => {
      const input = sampleRead(version);
      const { payload: _payload, version: _version, ...envelope } = input;
      const result = readEventWith(registry, input);
      expect(result).toEqual({
        ok: true,
        event: {
          ...envelope,
          version: 3,
          payload: {
            title: "first",
            count: version === 1 ? 0 : 4,
          },
        },
      });
    });
  }

  test("the converted event passes the version 3 read schema", () => {
    const result = readEventWith(registry, sampleRead(1));
    if (!result.ok) throw new Error("expected success");
    const current = registry.types.get("sample.recorded")?.versions.get(3);
    expect(current?.event.read.safeParse(result.event).success).toBe(true);
  });

  test("version 3 is returned unchanged", () => {
    const input = sampleRead(3);
    expect(readEventWith(registry, input)).toEqual({ ok: true, event: input });
  });
});

describe("failed conversion (US2 scenario 3)", () => {
  test("a converter whose output fails the next version is refused", () => {
    const broken = createRegistry([
      sampleType({ ...sampleConverters, 2: () => ({ title: "" }) }),
    ]);
    const refusal = refusalOf(readEventWith(broken, sampleRead(1)));
    expect(refusal.category).toBe("invalid-payload");
    expect(refusal.conversion).toEqual({ from: 2, to: 3 });
    expect(refusal.issues.map((issue) => issue.path)).toEqual([
      "payload.title",
      "payload.count",
    ]);
  });

  test("an invalid intermediate version is refused even if a later converter would repair it", () => {
    const repairing = createRegistry([
      sampleType({
        1: (payload: { name: string }) => ({ name: payload.name }),
        2: (payload: { name: string; count?: number }) => ({
          title: payload.name,
          count: payload.count ?? 0,
        }),
      }),
    ]);
    const refusal = refusalOf(readEventWith(repairing, sampleRead(1)));
    expect(refusal).toMatchObject({
      category: "invalid-payload",
      conversion: { from: 1, to: 2 },
      type: "sample.recorded",
      version: 1,
    });
    expect(refusal.issues.map((issue) => issue.path)).toEqual([
      "payload.count",
    ]);
  });

  test("a converter that throws is refused, and the call does not throw", () => {
    const throwing = createRegistry([
      sampleType({
        ...sampleConverters,
        1: () => {
          throw new Error("boom");
        },
      }),
    ]);
    const refusal = refusalOf(readEventWith(throwing, sampleRead(1)));
    expect(refusal.category).toBe("invalid-payload");
    expect(refusal.conversion).toEqual({ from: 1, to: 2 });
    expect(refusal.issues[0]?.message).toContain("boom");
  });

  test("an older event whose own payload is invalid is refused before conversion", () => {
    const input = { ...sampleRead(1), payload: { name: "" } };
    const refusal = refusalOf(readEventWith(registry, input));
    expect(refusal.category).toBe("invalid-payload");
    expect(refusal.conversion).toBeUndefined();
  });
});

describe("converter completeness (US2 scenario 4, SC-005)", () => {
  for (const missing of [1, 2]) {
    test(`a registry without the converter from version ${missing} fails to build`, () => {
      const converters = { ...sampleConverters };
      delete converters[missing];
      expect(() => createRegistry([sampleType(converters)])).toThrow(
        `event type sample.recorded has no converter from version ${missing} to version ${missing + 1}`,
      );
    });
  }

  test("a gap in the versions fails to build", () => {
    const [first, , third] = sampleType().versions;
    if (!first || !third) throw new Error("expected three versions");
    expect(() =>
      createRegistry([sampleType(sampleConverters, [first, third])]),
    ).toThrow(
      "event type sample.recorded must list versions 1 to N in order: expected version 2, found 3",
    );
  });

  test("a type registered twice fails to build", () => {
    expect(() => createRegistry([sampleType(), sampleType()])).toThrow(
      "event type sample.recorded is registered twice",
    );
  });
});

describe("the test-only type stays out of production (US2 scenario 6)", () => {
  test("eventTypes does not list it", () => {
    expect(eventTypes.map((entry) => entry.type)).not.toContain(
      "sample.recorded",
    );
  });

  test("the production readEvent refuses it as an unknown type", () => {
    const result = readEvent(sampleRead(3));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal.category).toBe("unknown-type");
  });
});

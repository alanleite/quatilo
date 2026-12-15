import { describe, expect, test } from "bun:test";
import { createRegistry } from "../src/domain/registry";
import { validateEventForWriteWith } from "../src/domain/validate";
import { validateEventForWrite } from "../src/index";
import { sessionRunWritten, versionApprovedWritten, without } from "./fixtures";
import { sampleRead, sampleType } from "./test-type";

describe("validation for writing", () => {
  test("a valid written event of each type is accepted", () => {
    for (const input of [versionApprovedWritten(), sessionRunWritten()]) {
      expect(validateEventForWrite(input) as unknown).toEqual({
        ok: true,
        event: input,
      });
    }
  });

  test("session.run carries the session's thinking and fallback, each optional (spec 018)", () => {
    const base = sessionRunWritten();
    const payload = base.payload as { session: Record<string, unknown> };
    const withModels = {
      ...base,
      payload: {
        ...payload,
        session: {
          ...payload.session,
          thinking: "high",
          fallback: { model: "openrouter/a/b", thinking: "low" },
        },
      },
    };
    expect(validateEventForWrite(withModels).ok).toBe(true);
    const badFallback = {
      ...withModels,
      payload: {
        ...withModels.payload,
        session: { ...withModels.payload.session, fallback: { model: "x" } },
      },
    };
    expect(validateEventForWrite(badFallback).ok).toBe(false);
  });

  test("an event carrying an order is refused (US1 scenario 10)", () => {
    const result = validateEventForWrite({
      order: 1,
      ...versionApprovedWritten(),
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal.category).toBe("invalid-envelope");
    expect(result.refusal.issues.map((issue) => issue.path)).toEqual(["order"]);
  });

  test("the written form applies the same type rules as the read form", () => {
    const result = validateEventForWrite({
      ...versionApprovedWritten(),
      actor: { kind: "agent-session", id: "session-1" },
    });
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal.category).toBe("invalid-envelope");
    expect(result.refusal.issues.map((issue) => issue.path)).toEqual([
      "actor.kind",
    ]);
  });

  test("an older version cannot be written (US2 scenario 5)", () => {
    const registry = createRegistry([sampleType()]);
    for (const version of [1, 2] as const) {
      const input = without(sampleRead(version), "order");
      const result = validateEventForWriteWith(registry, input);
      expect(result.ok).toBe(false);
      if (result.ok) return;
      expect(result.refusal.category).toBe("invalid-envelope");
      expect(result.refusal.issues.map((issue) => issue.path)).toEqual([
        "version",
      ]);
      expect(result.refusal.version).toBe(version);
    }
    const current = without(sampleRead(3), "order");
    expect(validateEventForWriteWith(registry, current).ok).toBe(true);
  });

  test("an older version is refused on version even when its payload is also invalid", () => {
    const registry = createRegistry([sampleType()]);
    const input = { ...without(sampleRead(1), "order"), payload: {} };
    const result = validateEventForWriteWith(registry, input);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.refusal.category).toBe("invalid-envelope");
    expect(result.refusal.issues.map((issue) => issue.path)).toEqual([
      "version",
    ]);
  });
});

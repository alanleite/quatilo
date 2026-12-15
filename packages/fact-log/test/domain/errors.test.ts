import { expect, test } from "bun:test";
import {
  factWriteRefused,
  isFactWriteRefused,
  isReaderStopped,
  readerStopped,
} from "../../src/domain/errors.ts";

test("a refused write is a plain value recognized by its guard", () => {
  const refusal = {
    category: "duplicate",
    id: "id-1",
    type: "version.approved",
  } as const;
  expect(factWriteRefused(refusal)).toEqual({
    kind: "fact-write-refused",
    refusal,
  });
  expect(isFactWriteRefused(factWriteRefused(refusal))).toBe(true);
  expect(isReaderStopped(factWriteRefused(refusal))).toBe(false);
});

test("a stopped reader is a plain value recognized by its guard", () => {
  const stopped = readerStopped({
    reason: "handler-failed",
    reader: "a",
    fact: { order: 3 },
    cause: "boom",
  });
  expect(stopped).toEqual({
    kind: "reader-stopped",
    reason: "handler-failed",
    reader: "a",
    fact: { order: 3 },
    cause: "boom",
  });
  expect(isReaderStopped(stopped)).toBe(true);
  expect(isFactWriteRefused(stopped)).toBe(false);
});

test("the guards refuse other values", () => {
  for (const value of [
    null,
    undefined,
    "reader-stopped",
    [],
    {},
    new Error("x"),
  ]) {
    expect(isFactWriteRefused(value)).toBe(false);
    expect(isReaderStopped(value)).toBe(false);
  }
});

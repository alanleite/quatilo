import { expect, test } from "bun:test";
import { encodeCursor, parseCursor } from "../../src/domain/list-cursor.ts";

const filters = {
  archive: "active" as const,
  flow: null,
  step: null,
  needsMe: false,
  updatedSince: null,
};

test("cursor preserves microseconds and is bound to filters", () => {
  const position = {
    createdAt: "2026-12-13T12:13:14.123456Z",
    id: "dfb95919-e9bb-4b8b-9f08-9f34b88a2e99",
  };
  const cursor = encodeCursor(position, filters);
  expect(parseCursor(cursor, filters)).toEqual(position);
  expect(parseCursor(cursor, { ...filters, archive: "archived" })).toBeNull();
  expect(parseCursor("not-base64", filters)).toBeNull();
});

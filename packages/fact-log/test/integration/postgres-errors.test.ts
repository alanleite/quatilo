import { describe, expect, test } from "bun:test";
import { isLostConnection } from "../../src/adapters/postgres-errors.ts";

describe("lost connections (research R10)", () => {
  for (const code of [
    "CONNECTION_CLOSED",
    "CONNECTION_DESTROYED",
    "CONNECT_TIMEOUT",
    "ECONNRESET",
    "ECONNREFUSED",
    "57P01",
    "57P02",
    "57P03",
    "08006",
    "08P01",
  ])
    test(`code ${code} is a lost connection`, () => {
      expect(isLostConnection({ code })).toBe(true);
    });

  test("a socket errno is a lost connection", () => {
    expect(isLostConnection({ errno: "ECONNRESET" })).toBe(true);
  });

  for (const code of ["23505", "P0001", "25P02", "CONNECTION_ENDED", "40001"])
    test(`code ${code} is not a lost connection`, () => {
      expect(isLostConnection({ code })).toBe(false);
    });

  test("a plain error, a string and null are not lost connections", () => {
    expect(isLostConnection(new Error("boom"))).toBe(false);
    expect(isLostConnection("ECONNRESET")).toBe(false);
    expect(isLostConnection(null)).toBe(false);
  });
});

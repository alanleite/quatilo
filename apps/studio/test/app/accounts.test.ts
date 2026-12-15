// Changing an account's password on the fakes (specs/010-user-password).
import { describe, expect, test } from "bun:test";
import {
  addAccount,
  addFirstAccount,
  changePassword,
} from "../../src/app/accounts.ts";
import { isRefusal } from "../../src/domain/errors.ts";
import { passwordLength, typePassword } from "../../src/domain/password.ts";
import { studio } from "./harness.ts";

const signInAnswer = (s: ReturnType<typeof studio>, password: string) =>
  s.call("POST", "/sessions", null, { username: "ana", password });

describe("changing a password", () => {
  test("signing out ends the current token and rejects it afterwards", async () => {
    const s = studio();
    await s.signIn("ana");
    expect((await s.call("DELETE", "/sessions", "ana")).status).toBe(204);
    expect((await s.call("GET", "/flows", "ana")).status).toBe(401);
    expect((await s.call("DELETE", "/sessions", "ana")).status).toBe(401);
    expect((await s.call("DELETE", "/sessions", null)).status).toBe(401);
  });
  test("only the new password signs in, and the old token stops working", async () => {
    const s = studio();
    await s.signIn("ana");
    expect((await s.call("GET", "/flows", "ana")).status).toBe(200);
    expect(await changePassword(s.ports, "ana", "a-new-password")).toBe(
      "changed",
    );
    const old = await s.call("GET", "/flows", "ana");
    expect(old.status).toBe(401);
    expect(old.body.error?.code).toBe("unauthenticated");
    expect((await signInAnswer(s, "a-long-password")).status).toBe(401);
    expect((await signInAnswer(s, "a-new-password")).status).toBe(201);
  });

  test("an unknown account is refused and nothing is created", async () => {
    const s = studio();
    const refused = await changePassword(s.ports, "bob", "a-new-password");
    expect(refused).toMatchObject({
      code: "unknown-account",
      message: "bob has no account",
    });
    expect(await s.ports.auth.verify("bob", "a-new-password")).toBe(false);
  });

  test("a password outside the rule is refused, and the old password and token keep working", async () => {
    const s = studio();
    await s.signIn("ana");
    for (const password of [
      "a".repeat(passwordLength.min - 1),
      "a".repeat(passwordLength.max + 1),
    ]) {
      const refused = await changePassword(s.ports, "ana", password);
      expect(isRefusal(refused) && refused.code).toBe("invalid-password");
      expect(isRefusal(refused) && refused.message).toBe(
        "the password needs 8 to 1024 characters",
      );
    }
    expect((await s.call("GET", "/flows", "ana")).status).toBe(200);
    expect((await signInAnswer(s, "a-long-password")).status).toBe(201);
  });

  test("the bounds of the rule are allowed", async () => {
    const s = studio();
    await s.signIn("ana");
    for (const password of [
      "a".repeat(passwordLength.min),
      "a".repeat(passwordLength.max),
    ])
      expect(await changePassword(s.ports, "ana", password)).toBe("changed");
  });

  test("an account no longer in teams/ still gets a new password", async () => {
    const s = studio();
    await s.ports.auth.addAccount(
      "zoe",
      "a-long-password",
      s.ports.clock.now(),
    );
    expect(await s.ports.roles.rolesOf("zoe")).toBeNull();
    expect(await changePassword(s.ports, "zoe", "a-new-password")).toBe(
      "changed",
    );
    expect(await s.ports.auth.verify("zoe", "a-new-password")).toBe(true);
  });

  test("creating an account follows the same rule", async () => {
    const s = studio();
    const refused = await addAccount(s.ports, "ana", "short");
    expect(isRefusal(refused) && refused.code).toBe("invalid-password");
    expect(await s.ports.auth.verify("ana", "short")).toBe(false);
  });
});

describe("typing at the hidden prompt", () => {
  test("Enter gives what was typed, across pieces of input", () => {
    const first = typePassword("", "a-lo");
    expect(first).toEqual({ typed: "a-lo" });
    expect(typePassword("a-lo", "ng-password\r")).toEqual({
      password: "a-long-password",
    });
    expect(typePassword("", "x\n")).toEqual({ password: "x" });
    expect(typePassword("", "\r")).toEqual({ password: "" });
  });

  test("Backspace removes the last character, a whole one", () => {
    expect(typePassword("abc", "\u007f\bd\r")).toEqual({ password: "ad" });
    expect(typePassword("a😀", "\u007f\r")).toEqual({ password: "a" });
    expect(typePassword("", "\u007f")).toEqual({ typed: "" });
  });

  test("Ctrl-C and Ctrl-D leave the prompt with no password", () => {
    expect(typePassword("abc", "d\u0003")).toEqual({ password: null });
    expect(typePassword("abc", "\u0004")).toEqual({ password: null });
  });
});

describe("the first account", () => {
  test("is created for a member only while Studio has no account", async () => {
    const s = studio();
    expect(await addFirstAccount(s.ports, "bea", "a-long-password")).toBe(
      "created",
    );
    expect(await addFirstAccount(s.ports, "caio", "a-long-password")).toBe(
      "accounts-exist",
    );
    expect(await s.ports.auth.verify("caio", "a-long-password")).toBe(false);
  });

  test("refuses someone outside teams/ and a password outside the rule", async () => {
    const s = studio();
    const outsider = await addFirstAccount(s.ports, "bob", "a-long-password");
    expect(isRefusal(outsider) && outsider.code).toBe("not-a-member");
    const short = await addFirstAccount(s.ports, "bea", "short");
    expect(isRefusal(short) && short.code).toBe("invalid-password");
    expect(await addFirstAccount(s.ports, "bea", "a-long-password")).toBe(
      "created",
    );
  });
});

// The contract every Authentication passes.
import { describe, expect, test } from "bun:test";
import type { Authentication } from "../ports.ts";

export function authenticationContract(
  name: string,
  setup: () => Promise<Authentication>,
) {
  describe(`Authentication contract: ${name}`, () => {
    test("an account verifies its password only, and is created once", async () => {
      const auth = await setup();
      const at = "2026-12-08T12:00:00.000Z";
      expect(await auth.addAccount("ana", "a-long-password", at)).toBe(
        "created",
      );
      expect(await auth.addAccount("ana", "another-password", at)).toBe(
        "exists",
      );
      expect(await auth.verify("ana", "a-long-password")).toBe(true);
      expect(await auth.verify("ana", "another-password")).toBe(false);
      expect(await auth.verify("nobody", "a-long-password")).toBe(false);
    });

    test("a first account is created only while there is no account", async () => {
      const auth = await setup();
      const at = "2026-12-08T12:00:00.000Z";
      expect(await auth.addFirstAccount("ana", "a-long-password", at)).toBe(
        "created",
      );
      expect(await auth.verify("ana", "a-long-password")).toBe(true);
      expect(await auth.addFirstAccount("bea", "a-long-password", at)).toBe(
        "accounts-exist",
      );
      expect(await auth.addFirstAccount("ana", "another-password", at)).toBe(
        "accounts-exist",
      );
      expect(await auth.verify("bea", "a-long-password")).toBe(false);
      expect(await auth.verify("ana", "another-password")).toBe(false);
    });

    test("two first accounts at once create exactly one", async () => {
      const auth = await setup();
      const at = "2026-12-08T12:00:00.000Z";
      const answers = await Promise.all(
        ["ana", "bea", "caio"].map((name) =>
          auth.addFirstAccount(name, "a-long-password", at),
        ),
      );
      expect(answers.filter((a) => a === "created")).toHaveLength(1);
    });

    test("a first account is not created after an ordinary one", async () => {
      const auth = await setup();
      const at = "2026-12-08T12:00:00.000Z";
      await auth.addAccount("ana", "a-long-password", at);
      expect(await auth.addFirstAccount("bea", "a-long-password", at)).toBe(
        "accounts-exist",
      );
      expect(await auth.verify("bea", "a-long-password")).toBe(false);
    });

    test("a new password replaces the old one, only for an existing account", async () => {
      const auth = await setup();
      await auth.addAccount(
        "ana",
        "a-long-password",
        "2026-12-08T12:00:00.000Z",
      );
      expect(await auth.setPassword("ana", "a-new-password")).toBe("changed");
      expect(await auth.verify("ana", "a-new-password")).toBe(true);
      expect(await auth.verify("ana", "a-long-password")).toBe(false);
      expect(await auth.setPassword("nobody", "a-new-password")).toBe(
        "unknown",
      );
      expect(await auth.verify("nobody", "a-new-password")).toBe(false);
    });
  });
}

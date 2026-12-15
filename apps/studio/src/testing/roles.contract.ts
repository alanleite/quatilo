// The contract every Roles passes: each member's roles from the teams, read
// each time; a person not in them has none.
import { describe, expect, test } from "bun:test";
import type { Roles } from "../ports.ts";

export type RolesHarness = Readonly<{
  roles: Roles;
  /** Sets the teams to these members, with these roles each. */
  members: (
    members: Readonly<Record<string, readonly string[]>>,
  ) => Promise<void>;
  /** Makes the teams unreadable. */
  break: () => Promise<void>;
}>;

export function rolesContract(
  name: string,
  setup: () => Promise<RolesHarness>,
) {
  describe(`Roles contract: ${name}`, () => {
    test("a member's roles, a stranger's null, and changes read live", async () => {
      const h = await setup();
      await h.members({ ana: ["product"], caio: ["engineering", "product"] });
      expect(await h.roles.rolesOf("caio")).toEqual(["engineering", "product"]);
      expect(await h.roles.rolesOf("zoe")).toBeNull();
      await h.members({ ana: ["design"] });
      expect(await h.roles.rolesOf("ana")).toEqual(["design"]);
    });

    test("teams that cannot be read give their problems", async () => {
      const h = await setup();
      await h.break();
      const read = await h.roles.rolesOf("ana");
      expect(read !== null && "problems" in read).toBe(true);
    });
  });
}

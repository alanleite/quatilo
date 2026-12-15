// The in-memory Roles: each member's roles, or the problems of teams that
// cannot be read.
import type { Problems } from "../domain/catalog.ts";
import type { Roles } from "../ports.ts";

export type FakeRoles = Readonly<{
  roles: Roles;
  set: (
    members: Readonly<Record<string, readonly string[]>> | Problems,
  ) => void;
}>;

export function createFakeRoles(
  members: Readonly<Record<string, readonly string[]>> = {},
): FakeRoles {
  let current: Readonly<Record<string, readonly string[]>> | Problems = members;
  return {
    roles: {
      async rolesOf(username) {
        if ("problems" in current) return current as Problems;
        const roles = (current as Record<string, readonly string[]>)[username];
        return roles === undefined ? null : [...roles];
      },
    },
    set(next) {
      current = next;
    },
  };
}

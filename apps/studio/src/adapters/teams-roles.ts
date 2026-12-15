// Roles from the workspace's `teams/` folder, read each time a person reacts
// (docs/architecture/studio.md, "What is read live").
import { isProblems } from "../domain/catalog.ts";
import { parseTeams } from "../domain/workspace.ts";
import type { Roles, Workspace } from "../ports.ts";

export function createTeamsRoles(workspace: Workspace): Roles {
  return {
    async rolesOf(username) {
      const members = parseTeams(await workspace.teams());
      if (isProblems(members)) return members;
      const roles = members.get(username);
      return roles === undefined ? null : [...roles];
    },
  };
}

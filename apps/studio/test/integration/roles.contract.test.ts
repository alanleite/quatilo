// Roles from a real teams/ folder pass the same contract as the fake.
import { afterAll } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dump } from "js-yaml";
import { createFolderWorkspace } from "../../src/adapters/folder-workspace.ts";
import { createTeamsRoles } from "../../src/adapters/teams-roles.ts";
import { rolesContract } from "../../src/testing/roles.contract.ts";

const folders: string[] = [];
afterAll(() => {
  for (const f of folders) rmSync(f, { recursive: true, force: true });
});

rolesContract("teams folder", async () => {
  const folder = mkdtempSync(join(tmpdir(), "studio-teams-"));
  folders.push(folder);
  mkdirSync(join(folder, "teams"));
  const file = join(folder, "teams", "team.yaml");
  return {
    roles: createTeamsRoles(createFolderWorkspace(folder)),
    members: async (members) => {
      writeFileSync(
        file,
        dump({
          version: 1,
          members: Object.entries(members).map(([username, roles]) => ({
            email: `${username}@example.com`,
            name: username,
            username,
            roles,
          })),
        }),
      );
    },
    break: async () => writeFileSync(file, "members: [unclosed"),
  };
});

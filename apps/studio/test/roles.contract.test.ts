import { rolesContract } from "../src/testing/roles.contract.ts";
import { createFakeRoles } from "../src/testing/roles.fake.ts";

rolesContract("fake", async () => {
  const fake = createFakeRoles();
  return {
    roles: fake.roles,
    members: async (members) => fake.set(members),
    break: async () =>
      fake.set({ problems: ["teams/team.yaml: cannot be read"] }),
  };
});

import { installationContract } from "../src/testing/installation.contract";
import { createFakeInstallation } from "../src/testing/installation.fake";

installationContract("fake", async () => {
  const previous = "/versions/old";
  const candidate = "/versions/new";
  const fake = createFakeInstallation({
    path: previous,
    schema: `sha256:${"a".repeat(64)}`,
    commit: null,
    version: null,
    timestamp: "2026-12-11T12:00:00Z",
  });
  return {
    installation: fake.installation,
    previous,
    candidate,
    selected: async () => fake.selected(),
  };
});

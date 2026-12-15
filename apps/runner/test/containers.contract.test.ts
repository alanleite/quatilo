// The fake containers pass the same contract suite as Docker.
import { containersSuite } from "../src/testing/containers.contract.ts";
import { createFakeContainers } from "../src/testing/containers.fake.ts";
import { missingImage, pinnedImage, testSpec } from "./fixtures/requests.ts";

containersSuite("fake", async () => {
  const fake = createFakeContainers();
  fake.addImage(pinnedImage);
  return {
    containers: fake.containers,
    image: pinnedImage,
    missingImage,
    spec: (overrides = {}) => ({
      ...testSpec({ runFolder: "/runs/r", workspace: "/ws" }),
      ...overrides,
    }),
  };
});

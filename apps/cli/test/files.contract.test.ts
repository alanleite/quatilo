import { filesContract } from "../src/testing/files.contract.ts";
import { createFakeFiles } from "../src/testing/files.fake.ts";

filesContract("fake", async () => ({
  files: createFakeFiles().files,
  root: "/tmp/fake",
}));

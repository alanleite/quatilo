// The fake run folders pass the same contract suite as the local disk.
import { runFoldersSuite } from "../src/testing/run-folders.contract.ts";
import {
  createFakeRunFolders,
  fakeOwner,
} from "../src/testing/run-folders.fake.ts";

runFoldersSuite(
  "fake",
  async (runsAtOnce) => {
    const fake = createFakeRunFolders({ runsAtOnce });
    return {
      folders: fake.folders,
      owner: fakeOwner,
      another: fake.another,
      bare: async (name) => fake.bare(name),
      holdInAnotherProcess: fake.holdInAnotherProcess,
      unwritablePlaces: async () => {
        const failing = createFakeRunFolders({ runsAtOnce });
        failing.fail("place");
        return failing.folders;
      },
      plant: async (name, path, entry) => fake.plant(name, path, entry),
      fileText: async (name, path) => fake.fileText(name, path),
    };
  },
  20,
);

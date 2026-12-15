// The fake name locks pass the same contract suite as the lock files.
import { nameLocksSuite } from "../src/testing/name-locks.contract.ts";
import { createFakeNameLocks } from "../src/testing/name-locks.fake.ts";

let counter = 0;

nameLocksSuite("fake", async () => {
  const fake = createFakeNameLocks();
  return {
    process: async () => fake.process(),
    name: () => {
      counter += 1;
      return `name-${counter}`;
    },
    breakLock: async (name) => fake.breakLock(name),
  };
});

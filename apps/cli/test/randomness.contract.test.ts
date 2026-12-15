import { randomnessContract } from "../src/testing/randomness.contract.ts";
import { createFakeRandomness } from "../src/testing/randomness.fake.ts";

randomnessContract("fake", async () => createFakeRandomness());

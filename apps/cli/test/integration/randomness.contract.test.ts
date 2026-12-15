import { randomness } from "../../src/adapters/randomness.ts";
import { randomnessContract } from "../../src/testing/randomness.contract.ts";

randomnessContract("crypto", async () => randomness);

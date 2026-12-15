import { idsContract } from "../src/testing/ids.contract.ts";
import { createFakeIds } from "../src/testing/ids.fake.ts";

idsContract("fake", async () => createFakeIds());

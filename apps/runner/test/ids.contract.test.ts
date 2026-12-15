// The fake ids pass the same contract suite as random UUIDs.
import { idsSuite } from "../src/testing/ids.contract.ts";
import { createFakeIds } from "../src/testing/ids.fake.ts";

idsSuite("fake", createFakeIds);

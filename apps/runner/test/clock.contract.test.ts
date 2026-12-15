// The fake clock passes the same contract suite as the system clock.
import { clockSuite } from "../src/testing/clock.contract.ts";
import { createFakeClock } from "../src/testing/clock.fake.ts";

clockSuite("fake", () => createFakeClock().clock);

import { clockContract } from "../src/testing/clock.contract.ts";
import { createFakeClock } from "../src/testing/clock.fake.ts";

clockContract("fake", async () => createFakeClock().clock);

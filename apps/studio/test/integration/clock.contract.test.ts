import { systemClock } from "../../src/adapters/system-clock.ts";
import { clockContract } from "../../src/testing/clock.contract.ts";

clockContract("system", async () => systemClock);

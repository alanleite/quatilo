import { machineContract } from "../src/testing/machine.contract.ts";
import { createFakeMachine } from "../src/testing/machine.fake.ts";

machineContract("fake", async (scenario) => ({
  machine: createFakeMachine(scenario).machine,
  folder: "/tmp/fake",
}));

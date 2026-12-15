import { processesContract } from "../src/testing/processes.contract.ts";
import { createFakeProcesses } from "../src/testing/processes.fake.ts";

processesContract("fake", async () => {
  const fake = createFakeProcesses();
  fake.codes.set("three", 3);
  fake.captures.set("complain", { code: 3, error: "trouble\n" });
  fake.captures.set("no-such-command", { code: 127, error: "" });
  fake.inputCodes.set("input", (text) => (text === "first line\n" ? 4 : 5));
  return {
    processes: fake.processes,
    long: ["sleep", "long"],
    three: ["bun", "three"],
    complain: ["bun", "complain"],
    missing: ["quatilo-no-such-command"],
    readsInput: ["bun", "input"],
    hold: async () => {
      fake.busyPorts.add(5000);
      return { port: 5000, free: () => fake.busyPorts.delete(5000) };
    },
  };
});

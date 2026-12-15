import { serviceManagerContract } from "../src/testing/service-manager.contract.ts";
import { createFakeServiceManager } from "../src/testing/service-manager.fake.ts";

serviceManagerContract("fake", async () => {
  const { manager, states } = createFakeServiceManager();
  const unit = { name: "disposable" };
  states.set(unit.name, { kind: "stopped" });
  return {
    manager,
    unit,
    digest: "a".repeat(64),
    async start() {
      states.set(unit.name, { kind: "running", pid: 100 });
    },
    async cleanup() {},
  };
});

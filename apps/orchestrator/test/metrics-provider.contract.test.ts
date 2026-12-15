import { createFakeCapabilityPlugins } from "../src/testing/capability-plugins.fake.ts";
import { metricsProviderContract } from "../src/testing/metrics-provider.contract.ts";
import { createMetricsFake } from "../src/testing/metrics-provider.fake.ts";

metricsProviderContract(async (scenario, now = "2026-12-12T00:01:00Z") =>
  createFakeCapabilityPlugins(
    { metrics: createMetricsFake(scenario) },
    { now: () => now },
  ),
);

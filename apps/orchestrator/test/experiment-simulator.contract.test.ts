import { experimentSimulatorContract } from "../src/testing/experiment-simulator.contract.ts";
import { createFakeExperimentSimulator } from "../src/testing/experiment-simulator.fake.ts";

experimentSimulatorContract(async () => createFakeExperimentSimulator());

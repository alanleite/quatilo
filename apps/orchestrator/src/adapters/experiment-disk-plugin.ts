import { createDiskExperimentSimulator } from "./experiment-simulator.ts";
import { experimentPlugin } from "./experiment-plugin.ts";

export default experimentPlugin(createDiskExperimentSimulator);

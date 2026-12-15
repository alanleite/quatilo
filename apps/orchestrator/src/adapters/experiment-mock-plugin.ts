import { createExperimentServiceMock } from "./experiment-service-mock.ts";
import { experimentPlugin } from "./experiment-plugin.ts";

export default experimentPlugin(createExperimentServiceMock);

import { createRegistry } from "./registry";
import { launchFactTypes } from "./types/launch-facts";
import { orchestratorFactTypes } from "./types/orchestrator-facts";
import { runEventTypes } from "./types/run-events";
import { sessionRun } from "./types/session-run";
import { studioFactTypes } from "./types/studio-facts";

/** Every production event type. Adding a type here adds it to the export. */
export const productionTypes = [
  ...studioFactTypes,
  sessionRun,
  ...runEventTypes,
  ...orchestratorFactTypes,
  ...launchFactTypes,
] as const;

export const productionRegistry = createRegistry(productionTypes);

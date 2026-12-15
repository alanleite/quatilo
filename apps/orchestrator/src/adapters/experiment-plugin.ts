import { isAbsolute } from "node:path";
import { capabilityRequests, providerEnvelope } from "@quatilo/contracts";
import type { ExperimentRequest } from "../domain/experiment-simulation.ts";
import type { ExperimentSimulator } from "../ports.ts";

export function experimentPlugin(
  create: (directory: string) => ExperimentSimulator,
) {
  return async (input: unknown) => {
    const envelope = providerEnvelope.parse(input);
    if (envelope.capability !== "experiments")
      throw new Error("invalid capability");
    if (envelope.operation === "manifest") return { ...envelope, data: null };
    const schemas: Record<
      string,
      { safeParse: (data: unknown) => { success: boolean } }
    > = capabilityRequests.experiments;
    if (
      !Object.hasOwn(schemas, envelope.operation) ||
      !schemas[envelope.operation]?.safeParse(envelope.data).success
    )
      throw new Error("invalid request");
    const directory = process.env.EXPERIMENTS_DIRECTORY;
    if (!directory || !isAbsolute(directory))
      throw new Error("invalid directory");
    const request = {
      operation: envelope.operation,
      ...(envelope.data as object),
    } as ExperimentRequest;
    const result = await create(directory).invoke(
      request,
      new Date().toISOString(),
    );
    if (!result) throw new Error("experiment unavailable");
    return { ...envelope, data: result };
  };
}

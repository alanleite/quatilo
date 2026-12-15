import { expect, test } from "bun:test";
export { flagsConformance } from "./flags.contract";
import {
  capabilityRequests,
  capabilityResponses,
  providerEnvelope,
  type CapabilityRequest,
} from "../domain/capabilities";
export { experimentSimulatorContract } from "./experiment-simulator.contract";

export function effectValuesMatch(
  request: Record<string, unknown>,
  response: Record<string, unknown>,
): boolean {
  return (
    (!("percentage" in request) ||
      response.percentage === request.percentage) &&
    (!("variants" in request) ||
      JSON.stringify(response.variants) === JSON.stringify(request.variants))
  );
}

export function pluginConformance(
  request: CapabilityRequest,
  invoke: (request: CapabilityRequest) => Promise<unknown>,
) {
  test("returns the same capability, version and operation", async () => {
    const parsed = providerEnvelope.safeParse(await invoke(request));
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data.capability).toBe(request.capability);
      expect(parsed.data.version).toBe(request.version);
      expect(parsed.data.operation).toBe(request.operation);
      const requests: Record<
        string,
        { safeParse: (data: unknown) => { success: boolean } }
      > = capabilityRequests[request.capability];
      expect(requests[request.operation]?.safeParse(request.data).success).toBe(
        true,
      );
      expect(
        capabilityResponses[request.capability].safeParse(parsed.data.data)
          .success,
      ).toBe(true);
      const requestData = request.data as Record<string, unknown>;
      const responseData = parsed.data.data as Record<string, unknown>;
      for (const key of [
        "service",
        "environment",
        "version",
        "flag",
        "experiment",
        "metric",
        "windowStart",
        "windowEnd",
        "alertId",
        "operationId",
        "subject",
      ]) {
        if (key in requestData)
          expect(responseData[key]).toEqual(requestData[key]);
      }
      expect(effectValuesMatch(requestData, responseData)).toBe(true);
    }
  });
}

// Sequences the cycle's screens share: starting a flow and opening its first
// step, and reading several steps or several artifacts' activity at once.
// Studio decides each start; a refused read leaves its step out.
import {
  type ApiRefusal,
  type ArtifactEvent,
  isApiRefusal,
  type Step,
} from "../../domain/api.ts";
import type { OpenCandidate } from "../../domain/cycle.ts";
import type { Route } from "../../domain/route.ts";
import type { StudioApi } from "../../ports.ts";

/**
 * Starts `flow` on `artifact`, a new one when null, and answers where to go:
 * the new flow run's first step, or the artifact when its first step cannot be
 * read; Studio's refusal when it refuses the start.
 */
export async function startFlow(
  api: StudioApi,
  token: string,
  flow: string,
  artifact: string | null,
): Promise<Route | ApiRefusal> {
  const started = await api.startFlowRun(token, flow, artifact);
  if (isApiRefusal(started)) return started;
  const read = await api.artifact(token, started.artifact);
  const first = isApiRefusal(read)
    ? undefined
    : read.flowRuns.find((r) => r.id === started.flowRun)?.steps[0];
  return first === undefined
    ? { screen: "artifact", id: started.artifact }
    : { screen: "step", flowRun: started.flowRun, step: first.id };
}

/** Reads each step at once; a refused or unreachable read answers null. */
export const readSteps = (
  api: StudioApi,
  token: string,
  candidates: readonly OpenCandidate[],
): Promise<
  readonly Readonly<{ candidate: OpenCandidate; step: Step | null }>[]
> =>
  Promise.all(
    candidates.map(async (candidate) => {
      const step = await api.step(token, candidate.flowRun, candidate.step);
      return { candidate, step: isApiRefusal(step) ? null : step };
    }),
  );

export const readActivity = (
  api: StudioApi,
  token: string,
  artifacts: readonly string[],
): Promise<
  readonly Readonly<{
    artifact: string;
    events: readonly ArtifactEvent[] | null;
  }>[]
> =>
  Promise.all(
    artifacts.map(async (artifact) => {
      const result = await api.artifactEvents(token, artifact);
      return { artifact, events: isApiRefusal(result) ? null : result.events };
    }),
  );

import { projectArtifactEvent } from "../domain/artifact-events.ts";
import type { ArtifactEvents, StudioStore } from "../ports.ts";

export async function projectFact<Tx>(
  events: ArtifactEvents<Tx>,
  fact: Readonly<Record<string, unknown>>,
  tx: Tx,
  store: Pick<StudioStore<Tx>, "artifactOfFlowRun">,
): Promise<void> {
  const artifact =
    fact.type === "run.pull-request-ready" && typeof fact.flowRun === "string"
      ? await store.artifactOfFlowRun(tx, fact.flowRun)
      : fact.artifact;
  const payload = fact.payload as Readonly<Record<string, unknown>> | undefined;
  const executionRun =
    fact.type === "run.pull-request-ready" &&
    typeof artifact === "string" &&
    typeof payload?.runId === "string" &&
    typeof fact.order === "number"
      ? await events.executionForWork(
          tx,
          artifact,
          payload.runId,
          String(fact.order),
        )
      : null;
  const event = projectArtifactEvent({ ...fact, artifact, executionRun });
  if (event !== null) await events.save(tx, event);
}

// An artifact fixture as the versioned list answers it
// (specs/070-studio-web-parity): its latest flow run and that run's current
// step, for screens rendered from recorded answers.
import type { Artifact, ArtifactSummary } from "../domain/api.ts";
import { currentStep } from "../domain/artifacts.ts";

export function asSummary(
  artifact: Artifact,
  updatedAt = artifact.createdAt,
): ArtifactSummary {
  const run =
    artifact.flowRuns.toSorted((a, b) => b.ordinal - a.ordinal)[0] ?? null;
  const step = run === null ? null : currentStep(run);
  return {
    id: artifact.id,
    title: artifact.title ?? null,
    createdBy: artifact.createdBy,
    createdAt: artifact.createdAt,
    updatedAt,
    archived: artifact.archived ?? false,
    archivedAt: artifact.archivedAt ?? null,
    archivedBy: artifact.archivedBy ?? null,
    ...(artifact.tags === undefined ? {} : { tags: artifact.tags }),
    flowRun:
      run === null
        ? null
        : {
            id: run.id,
            flow: run.flow,
            state: run.state,
            step:
              step === null
                ? null
                : {
                    id: step.id,
                    name: step.name,
                    state: step.state,
                    version: step.version,
                  },
          },
  };
}

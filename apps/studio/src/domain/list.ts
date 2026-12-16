import { isEmpty } from "./catalog.ts";
import type { ListFilters, ListPosition } from "./list-cursor.ts";
import type { FlowRunState, StepState } from "./run.ts";

export function actionAvailable(
  fields: readonly Readonly<{
    readOnly: boolean;
    required: boolean;
    input: unknown;
  }>[],
  skills: Readonly<{ start?: string; revision?: string }>,
): boolean {
  const unfilled = fields.some(
    (field) => !field.readOnly && field.required && isEmpty(field.input),
  );
  const editable = fields.some((field) => !field.readOnly);
  return (
    unfilled ||
    !editable ||
    (!skills.start && !skills.revision) ||
    !!skills.revision
  );
}

export type ArtifactSummary = Readonly<{
  id: string;
  title: string | null;
  tags: readonly string[];
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  archived: boolean;
  archivedAt: string | null;
  archivedBy: string | null;
  stoppedExecutions?: readonly Readonly<{
    executionRun: string;
    kind: string;
    reason: string;
  }>[];
  pendingLaunches?: readonly Readonly<{
    launch: string;
    execution: string;
    reason: string;
  }>[];
  flowRun: Readonly<{
    id: string;
    flow: Readonly<{ id: string; name: string; version: number }>;
    state: FlowRunState;
    step: Readonly<{
      id: string;
      name: string;
      state: StepState;
      version: number | null;
    }> | null;
  }> | null;
  /** The flow runs that finished on the artifact, in the order they finished. */
  finishedFlowRuns: readonly Readonly<{
    id: string;
    flow: Readonly<{ id: string; name: string; version: number }>;
    finishedAt: string;
  }>[];
}>;

export type ListCandidate = Readonly<{
  summary: ArtifactSummary;
  position: ListPosition;
  requiredRoles: readonly string[];
  reacted: boolean;
  actionAvailable: boolean;
  stoppedExecutions: readonly string[];
}>;

export type ListBatch = Readonly<{
  filters: ListFilters;
  position: ListPosition | null;
  person: string;
  limit: number;
}>;

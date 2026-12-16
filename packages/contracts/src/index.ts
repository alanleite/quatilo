import type {
  EventKind,
  EventTypeDefinition,
  ReadEventOf,
  WrittenEventOf,
} from "./domain/define";

export {
  type Capability,
  type CapabilityRequest,
  capability,
  capabilityRequests,
  capabilityResponses,
  experimentResults,
  providerEnvelope,
} from "./domain/capabilities";

import type { Producer } from "./domain/envelope";
import { productionRegistry, type productionTypes } from "./domain/production";
import type { ValidationResult } from "./domain/refusal";
import { readEventWith, validateEventForWriteWith } from "./domain/validate";

export type { EventKind } from "./domain/define";
export type { ActorKind, Producer } from "./domain/envelope";
export {
  type LaunchChoice,
  type LaunchComparison,
  type LaunchEffect,
  type LaunchEffectOutcome,
  type LaunchGuardrail,
  type LaunchProgress,
  launchChoice,
  launchComparison,
  launchEffect,
  launchEffectOutcome,
  launchGuardrail,
  launchProgress,
  type ProtectionReading,
  protectionReading,
} from "./domain/managed-launch";
export type {
  Refusal,
  RefusalCategory,
  RefusalIssue,
  ValidationResult,
} from "./domain/refusal";
export { parseRollout, type Rollout, rolloutSchema } from "./domain/rollout";

type ProductionType = (typeof productionTypes)[number];

type ReadUnion<D> = D extends EventTypeDefinition ? ReadEventOf<D> : never;
type WrittenUnion<D> = D extends EventTypeDefinition
  ? WrittenEventOf<D>
  : never;

/** The read form of the current version of every production type, discriminated on `type`. */
export type CurrentEvent = ReadUnion<ProductionType>;

/** The written form of the current version of every production type, discriminated on `type`. */
export type WrittenEvent = WrittenUnion<ProductionType>;

export interface EventTypeInfo {
  type: string;
  kind: EventKind;
  owners: readonly Producer[];
  currentVersion: number;
  versions: readonly number[];
}

/** The production event types. */
export const eventTypes: readonly EventTypeInfo[] = Object.freeze(
  [...productionRegistry.types.values()].map((registered) =>
    Object.freeze({
      type: registered.type,
      kind: registered.kind,
      owners: Object.freeze([...registered.owners]),
      currentVersion: registered.currentVersion,
      versions: Object.freeze([...registered.versions.keys()]),
    }),
  ),
);

/**
 * Validates an event read from storage and returns it in the current version
 * of its type, or a refusal. Never throws.
 */
export function readEvent(input: unknown): ValidationResult<CurrentEvent> {
  return readEventWith(
    productionRegistry,
    input,
  ) as ValidationResult<CurrentEvent>;
}

/**
 * Validates an event before it is written: only the current version, without
 * `order`. Returns the event or a refusal. Never throws.
 */
export function validateEventForWrite(
  input: unknown,
): ValidationResult<WrittenEvent> {
  return validateEventForWriteWith(
    productionRegistry,
    input,
  ) as ValidationResult<WrittenEvent>;
}

export {
  branchName,
  branchNamePattern,
  type CodeRequest,
  codeRequest,
  type PullRequestText,
  pullRequestText,
  pullRequestTitleMaxLength,
  contentHashPattern,
  filePathConflicts,
  filePathProblem,
  modelPattern,
  type PrepareMode,
  prepareModes,
  previewHostAddress,
  previewPorts,
  type StepRequest,
  safeNamePattern,
  sessionControlPort,
  stepRequestSchema,
} from "./domain/runner/step-request";
export {
  type CodeReport,
  codeReport,
  commitPattern,
  diagnosticOutcome,
  type FallbackReason,
  fallbackReasons,
  type Ran,
  type RunDiagnostic,
  type RunOutcome,
  runDiagnostics,
  runOutcomes,
  type StepResult,
  stepResultObject,
  stepResultSchema,
} from "./domain/runner/step-result";
export {
  declaredProviders,
  isModelProblems,
  type ModelChoice,
  type ModelProblems,
  type ModelsFile,
  modelsFileSchema,
  parseModels,
  providerOf,
  type SessionModels,
  sessionModels,
  thinking,
  thinkingPattern,
  workspaceModel,
} from "./domain/workspace/models";
export {
  mergeMethod,
  type MergeMethod,
  type Service,
  type ServiceFile,
  type ServicesRead,
  serviceSchema,
  validateServices,
} from "./domain/workspace/services";
export {
  isTag,
  tag,
  tagMaxLength,
  tagPattern,
} from "./domain/workspace/tags";

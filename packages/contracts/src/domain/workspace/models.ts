import { z } from "zod";

/**
 * The workspace's `models.yaml`, version 1: the default model with its
 * thinking and the fallback model with its thinking, read the same way by
 * every requester of agent sessions, Studio and the Orchestrator
 * (specs/018-workspace-models, contracts/models.md). Reading the files and
 * parsing YAML or JSON stay in each component's adapters; this validates what
 * they parsed and resolves a step's models.
 */

/** A provider id: lowercase letters, digits and dashes. */
export const providerPattern = /^[a-z0-9][a-z0-9-]*$/;

/** A thinking: OpenCode's variant id of a model. */
export const thinkingPattern = /^[a-z0-9][a-z0-9-]{0,31}$/;

/** `provider/model`, with a provider id before the first `/`. */
export const workspaceModelPattern = /^[a-z0-9][a-z0-9-]*\/.+$/;

export const thinking = z
  .string()
  .regex(
    thinkingPattern,
    "must be lowercase letters, digits and dashes, at most 32 characters",
  );

export const workspaceModel = z
  .string()
  .regex(
    workspaceModelPattern,
    "must be provider/model, the provider of lowercase letters, digits and dashes",
  );

export const modelChoice = z.strictObject({
  model: workspaceModel,
  thinking: thinking.optional(),
});

export const sessionImage = z
  .string()
  .max(255)
  .regex(
    /^(?:[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?::[0-9]+)?\/)*[a-z0-9]+(?:(?:[._]|__|-+)[a-z0-9]+)*(?::[\w][\w.-]{0,127})?(?:@[a-zA-Z][a-zA-Z0-9_+.-]*:[a-zA-Z0-9=_-]{32,})?$/,
    "must be a local image name",
  );

export type ModelChoice = Readonly<z.infer<typeof modelChoice>>;

export const modelsFileSchema = z.strictObject({
  version: z.literal(1),
  default: modelChoice,
  fallback: modelChoice,
  image: sessionImage.optional(),
});

export type ModelsFile = Readonly<{
  version: 1;
  default: ModelChoice;
  fallback: ModelChoice;
  image?: string;
}>;

/** What one session request carries: its primary model and thinking, and the fallback. */
export type SessionModels = Readonly<{
  model: string;
  thinking?: string;
  fallback: ModelChoice;
  image?: string;
}>;

export type ModelProblems = Readonly<{ problems: readonly string[] }>;

export const isModelProblems = (value: unknown): value is ModelProblems =>
  typeof value === "object" &&
  value !== null &&
  "problems" in value &&
  Array.isArray((value as { problems: unknown }).problems);

/** The provider of `provider/model`. */
export const providerOf = (model: string): string =>
  model.slice(0, model.indexOf("/"));

const pathOf = (path: readonly PropertyKey[]): string =>
  path.map(String).join(".");

/**
 * The providers a parsed `opencode.json` declares: the keys of its
 * `provider`, which is where each provider's API key file is named.
 */
export function declaredProviders(
  parsed: unknown,
): readonly string[] | ModelProblems {
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return { problems: ["opencode.json: must be a JSON object"] };
  const provider = (parsed as { provider?: unknown }).provider;
  if (provider === undefined) return [];
  if (
    typeof provider !== "object" ||
    provider === null ||
    Array.isArray(provider)
  )
    return { problems: ["opencode.json: provider must be an object"] };
  return Object.keys(provider);
}

const undeclared = (
  where: string,
  model: string,
  providers: readonly string[],
): readonly string[] =>
  providers.includes(providerOf(model))
    ? []
    : [
        `${where}: the provider ${providerOf(model)} is not declared in opencode.json`,
      ];

/** The models file, validated strictly, with every provider declared. */
export function parseModels(
  parsed: unknown,
  providers: readonly string[],
): ModelsFile | ModelProblems {
  const checked = modelsFileSchema.safeParse(parsed);
  if (!checked.success)
    return {
      problems: checked.error.issues.map((issue) =>
        issue.path.length === 0
          ? `models.yaml: ${issue.message}`
          : `models.yaml: ${pathOf(issue.path)}: ${issue.message}`,
      ),
    };
  const file = checked.data;
  const problems = [
    ...undeclared("models.yaml: default.model", file.default.model, providers),
    ...undeclared(
      "models.yaml: fallback.model",
      file.fallback.model,
      providers,
    ),
  ];
  return problems.length > 0 ? { problems } : file;
}

/**
 * A session's models from the models file and what its step names: a step
 * that names a model runs it with its own thinking or none, since a thinking
 * belongs to a model; one that names only a thinking keeps the default
 * model; the fallback is always the file's.
 */
export function sessionModels(
  file: ModelsFile,
  step: Readonly<{ model?: string; thinking?: string }>,
  providers: readonly string[],
): SessionModels | ModelProblems {
  const fallback: ModelChoice = {
    model: file.fallback.model,
    ...(file.fallback.thinking === undefined
      ? {}
      : { thinking: file.fallback.thinking }),
  };
  if (step.model !== undefined) {
    const problems = undeclared(
      `the step's model ${step.model}`,
      step.model,
      providers,
    );
    if (problems.length > 0) return { problems };
    return {
      model: step.model,
      ...(step.thinking === undefined ? {} : { thinking: step.thinking }),
      fallback,
      ...(file.image === undefined ? {} : { image: file.image }),
    };
  }
  const chosen = step.thinking ?? file.default.thinking;
  return {
    model: file.default.model,
    ...(chosen === undefined ? {} : { thinking: chosen }),
    fallback,
    ...(file.image === undefined ? {} : { image: file.image }),
  };
}

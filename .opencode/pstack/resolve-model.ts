import { readFile } from "node:fs/promises";
import { join } from "node:path";

const singleRoles = [
  "feature",
  "refactoring",
  "bug-fix",
  "performance",
  "hillclimb",
  "judgment",
  "prose",
  "arena-cross-judge",
  "swarm-worker",
  "interrogate-reviewer",
  "exploration",
] as const;
const roles = [...singleRoles, "arena-candidates", "code-reviewer"] as const;
type Role = (typeof roles)[number];
type Mapping = Partial<Record<Role, string | string[]>>;
type Config = {
  roles: Mapping;
  crossJudgeByProvider?: Record<string, string>;
  fallback?: string;
};

function isModel(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)+(?:#[A-Za-z0-9._-]+)?$/.test(value)
  );
}

export function parseConfig(text: string): Config {
  const config: unknown = JSON.parse(text);
  if (!config || typeof config !== "object" || Array.isArray(config))
    throw new Error("config must be an object");
  const root = config as Record<string, unknown>;
  if (
    Object.keys(root).some(
      (key) =>
        !["version", "roles", "crossJudgeByProvider", "fallback"].includes(key),
    ) ||
    root.version !== 1 ||
    !root.roles ||
    typeof root.roles !== "object" ||
    Array.isArray(root.roles)
  )
    throw new Error('expected {"version":1,"roles":{...}}');
  const mapping = root.roles as Record<string, unknown>;
  for (const [role, value] of Object.entries(mapping)) {
    if (!roles.includes(role as Role)) throw new Error(`unknown role: ${role}`);
    if (role === "code-reviewer" && (!Array.isArray(value) || value.length < 2))
      throw new Error("code-reviewer must list at least two model IDs");
    if (Array.isArray(value)) {
      if (value.length === 0 || !value.every(isModel))
        throw new Error(`${role} must be a nonempty array of model IDs`);
      if (new Set(value).size !== value.length)
        throw new Error(`${role} must not contain duplicates`);
    } else if (!isModel(value)) {
      throw new Error(
        `${role} must be a model ID or nonempty array of model IDs`,
      );
    }
  }
  if (root.fallback !== undefined && !isModel(root.fallback))
    throw new Error("fallback must be a provider/model ID");
  if (root.crossJudgeByProvider !== undefined) {
    if (
      !root.crossJudgeByProvider ||
      typeof root.crossJudgeByProvider !== "object" ||
      Array.isArray(root.crossJudgeByProvider)
    )
      throw new Error("crossJudgeByProvider must be an object");
    for (const [provider, model] of Object.entries(root.crossJudgeByProvider)) {
      if (!/^[A-Za-z0-9._-]+$/.test(provider) || !isModel(model))
        throw new Error(
          "crossJudgeByProvider requires provider keys and model ID values",
        );
    }
  }
  return {
    roles: mapping as Mapping,
    ...(root.fallback === undefined
      ? {}
      : { fallback: root.fallback as string }),
    ...(root.crossJudgeByProvider === undefined
      ? {}
      : {
          crossJudgeByProvider: root.crossJudgeByProvider as Record<
            string,
            string
          >,
        }),
  };
}

export async function resolveModel(
  root: string,
  role: string,
  candidateProvider?: string,
) {
  if (!roles.includes(role as Role)) throw new Error(`unknown role: ${role}`);
  if (
    candidateProvider &&
    (role !== "arena-cross-judge" ||
      !/^[A-Za-z0-9._-]+$/.test(candidateProvider))
  )
    throw new Error("candidate provider is only valid for arena-cross-judge");
  let text: string;
  try {
    text = await readFile(join(root, ".opencode/pstack/models.json"), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT")
      return { status: "absent" as const };
    throw error;
  }
  const config = parseConfig(text);
  const value =
    (candidateProvider && config.crossJudgeByProvider?.[candidateProvider]) ||
    config.roles[role as Role];
  const fallback = config.fallback ? { fallback: config.fallback } : {};
  return value === undefined
    ? { status: "unconfigured" as const, ...fallback }
    : { status: "configured" as const, value, ...fallback };
}

if (import.meta.main) {
  try {
    const [role, root = process.cwd(), candidateProvider] =
      process.argv.slice(2);
    if (!role || process.argv.length > 5)
      throw new Error(
        "usage: bun .opencode/pstack/resolve-model.ts ROLE [PROJECT_ROOT [CANDIDATE_PROVIDER]]",
      );
    console.log(
      JSON.stringify(await resolveModel(root, role, candidateProvider)),
    );
  } catch (error) {
    console.error(
      `pstack model configuration error: ${Error.isError(error) ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

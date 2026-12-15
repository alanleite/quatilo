import {
  declaredProviders,
  isModelProblems,
  parseModels,
  sessionModels,
} from "@quatilo/contracts";
import {
  isProblems,
  loadExecutions,
  loadListeners,
  loadServices,
  parseOptions,
} from "../domain/workspace";
import type { Workspace } from "../ports";

export async function validateWorkspace(
  workspace: Workspace,
): Promise<string[]> {
  const [
    listeners,
    files,
    skills,
    serviceFiles,
    optionsFile,
    models,
    opencode,
    env,
  ] = await Promise.all([
    workspace.listeners(),
    workspace.executions(),
    workspace.skills(),
    workspace.services(),
    workspace.options(),
    workspace.models(),
    workspace.opencode(),
    workspace.env(),
  ]);
  const executions = loadExecutions(files, new Set(skills));
  const services = loadServices(serviceFiles);
  const options = parseOptions(optionsFile);
  const problems = [
    ...loadListeners(listeners).problems,
    ...executions.problems,
    ...(isProblems(services) ? services.problems : []),
    ...(isProblems(options) ? options.problems : []),
    ...(typeof env === "object" && env !== null
      ? [`.env cannot be read: ${env.unreadable}`]
      : []),
  ];
  if ("unreadable" in models.content)
    problems.push(`models.yaml cannot be read: ${models.content.unreadable}`);
  if ("unreadable" in opencode.content)
    problems.push(
      `opencode.json cannot be read: ${opencode.content.unreadable}`,
    );
  if ("unreadable" in models.content || "unreadable" in opencode.content)
    return problems;
  const providers = declaredProviders(opencode.content.parsed);
  if (isModelProblems(providers)) return [...problems, ...providers.problems];
  const parsed = parseModels(models.content.parsed, providers);
  if (isModelProblems(parsed)) return [...problems, ...parsed.problems];
  for (const execution of executions.byId.values()) {
    const file = files.find(
      (entry) =>
        "parsed" in entry.content &&
        typeof entry.content.parsed === "object" &&
        entry.content.parsed !== null &&
        "id" in entry.content.parsed &&
        entry.content.parsed.id === execution.id,
    )?.file;
    for (const step of execution.steps) {
      if (step.kind !== "session") continue;
      const selected = sessionModels(parsed, step, providers);
      if (isModelProblems(selected))
        problems.push(
          ...selected.problems.map(
            (p) => `${file ?? execution.id}: ${step.id}: ${p}`,
          ),
        );
    }
  }
  return problems;
}

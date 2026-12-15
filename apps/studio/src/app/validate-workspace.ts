import { isModelProblems, sessionModels } from "@quatilo/contracts";
import { isProblems } from "../domain/catalog";
import { loadFlows } from "../domain/flow";
import { parseTeams } from "../domain/workspace";
import type { Workspace } from "../ports";
import { readCatalog, readModels, readOptions } from "./context";

export async function validateWorkspace(
  workspace: Workspace,
): Promise<string[]> {
  const [catalog, options, models, teams, flows] = await Promise.all([
    readCatalog({ workspace }),
    readOptions({ workspace }),
    readModels({ workspace }),
    workspace.teams(),
    workspace.flows(),
  ]);
  const members = parseTeams(teams);
  const loaded = isProblems(catalog) ? null : loadFlows(flows, catalog);
  const modelProblems =
    loaded === null || isProblems(models)
      ? []
      : loaded.flows.flatMap((flow) => {
          const file = flows.find(
            (entry) =>
              "parsed" in entry.content &&
              typeof entry.content.parsed === "object" &&
              entry.content.parsed !== null &&
              "id" in entry.content.parsed &&
              entry.content.parsed.id === flow.id,
          )?.file;
          return flow.steps.flatMap((step) => {
            const selected = sessionModels(
              models.file,
              step.session,
              models.providers,
            );
            return isModelProblems(selected)
              ? selected.problems.map(
                  (problem) => `${file ?? flow.id}: ${step.id}: ${problem}`,
                )
              : [];
          });
        });
  return [
    ...(isProblems(catalog)
      ? catalog.problems.map((problem) => `catalog.yaml: ${problem}`)
      : []),
    ...(isProblems(options) ? options.problems : []),
    ...(isProblems(models) ? models.problems : []),
    ...(isProblems(members) ? members.problems : []),
    ...(loaded?.refused.flatMap(({ file, problems }) =>
      problems.map((problem) => `${file}: ${problem}`),
    ) ?? []),
    ...modelProblems,
  ];
}

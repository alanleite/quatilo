// Performs a reaction plan (src/domain/step-page.ts): each save in order,
// waiting for Studio's answer, and the reaction only when every save was
// accepted (CI-002).
import type { ApiRefusal, StepState } from "../../domain/api.ts";
import { isApiRefusal } from "../../domain/api.ts";
import type { ReactionPlan } from "../../domain/step-page.ts";
import type { StudioApi } from "../../ports.ts";

export async function performReaction(
  api: StudioApi,
  token: string,
  flowRun: string,
  step: string,
  plan: ReactionPlan,
  selectionRevision?: number,
): Promise<ApiRefusal | Readonly<{ state: StepState }>> {
  for (const save of plan.saves) {
    const saved = await api.saveInput(
      token,
      flowRun,
      step,
      save.field,
      plan.version,
      save.value,
    );
    if (isApiRefusal(saved)) return saved;
  }
  return api.react(
    token,
    flowRun,
    step,
    plan.version,
    plan.react,
    selectionRevision,
  );
}

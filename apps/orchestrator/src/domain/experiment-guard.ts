export type ExperimentHistory =
  | Readonly<{ kind: "known"; unresolved: readonly string[] }>
  | Readonly<{ kind: "unknown" }>;

export function canConfigureExperiment(
  history: ExperimentHistory,
  experiment: string,
): boolean {
  return history.kind === "known" && !history.unresolved.includes(experiment);
}

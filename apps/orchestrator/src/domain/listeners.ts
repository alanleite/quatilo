// Which listeners a fact matches (docs/architecture/orchestrator.md,
// "Listeners"): in this delivery, `flow-run.finished` of a named flow.
import type { Listener } from "./workspace.ts";

export type FactSeen = Readonly<{
  type: string;
  payload: Readonly<Record<string, unknown>>;
}>;

/** The listeners the fact matches, in the order of their ids. */
export function listenersFor(
  fact: FactSeen,
  listeners: Iterable<Listener>,
): readonly Listener[] {
  return [...listeners]
    .filter(
      (l) =>
        l.on === fact.type &&
        fact.type === "flow-run.finished" &&
        fact.payload.flow === l.flow,
    )
    .toSorted((a, b) => a.id.localeCompare(b.id));
}

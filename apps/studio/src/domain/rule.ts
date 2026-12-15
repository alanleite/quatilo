// A step's rule: a minimum number of people and the roles it requires
// (docs/architecture/studio.md, "Rule" and "The rule decides";
// specs/007-studio/data-model.md, "Rule").
import type { Rule } from "./flow.ts";

export type ReactionKind = "approve" | "request-revision";

/** Whether a reaction from someone holding these roles counts toward the rule. */
export const counts = (rule: Rule, roles: readonly string[]): boolean =>
  rule.roles.length === 0 || rule.roles.some((role) => roles.includes(role));

export type Counted = Readonly<{
  person: string;
  kind: ReactionKind;
  roles: readonly string[];
  counts: boolean;
}>;

export type Progress = Readonly<{
  /** The people whose last reaction counts, in the order they last reacted. */
  counted: readonly string[];
  /** Required roles no counted person holds. */
  missingRoles: readonly string[];
  met: boolean;
  /** When met: a revision when any counted reaction requests one, otherwise finished. */
  outcome: "revision" | "finished" | null;
}>;

/**
 * Counts the last reaction of each person, given in the order they were
 * recorded, against the rule; the roles are those each reaction recorded.
 */
export function progress(rule: Rule, reactions: readonly Counted[]): Progress {
  const last = reactions.filter(
    (r, i) =>
      !reactions.slice(i + 1).some((later) => later.person === r.person),
  );
  const counted = last.filter((r) => r.counts);
  const held = new Set(counted.flatMap((r) => r.roles));
  const missingRoles = rule.roles.filter((role) => !held.has(role));
  const met = counted.length >= rule.minPeople && missingRoles.length === 0;
  return {
    counted: counted.map((r) => r.person),
    missingRoles,
    met,
    outcome: !met
      ? null
      : counted.some((r) => r.kind === "request-revision")
        ? "revision"
        : "finished",
  };
}

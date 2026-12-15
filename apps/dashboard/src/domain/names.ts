// The name a person reads for a work item, deterministic from the data:
// the skill as a label, then the item's place among the items of its flow
// run with the same skill. `session.skill` "short-note", third of its flow
// run: "Short note 3".

export type FriendlyName = Readonly<{
  label: string;
  ordinal: number;
  name: string;
}>;

const record = (value: unknown): Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() !== "" ? value.trim() : null;

/** The session's skill of a work item payload, or null. */
export const skillOf = (payload: unknown): string | null =>
  text(record(record(payload).session).skill);

/** The session's model of a work item payload, or null. */
export const modelOf = (payload: unknown): string | null =>
  text(record(record(payload).session).model);

const fallbackWords: Readonly<Record<string, string>> = {
  "credential-refused": "credential refused",
  "usage-limit": "usage limit",
  "rate-limit": "rate limit",
  "provider-unavailable": "provider unavailable",
};

/** Why a run moved to the fallback model, in words; an unknown reason with dashes as spaces. */
export const fallbackLabel = (reason: string): string =>
  fallbackWords[reason] ?? reason.replace(/-+/g, " ");

/** The session's instructions of a work item payload, or null. */
export const instructionsOf = (payload: unknown): string | null =>
  text(record(record(payload).session).instructions);

/** "short-note" and "short_note" read "Short note"; dots become spaces too. */
export function labelOf(skill: string | null, itemType: string): string {
  const words = (skill ?? itemType)
    .replace(/[-_.]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (words === "") return "Item";
  return words.charAt(0).toUpperCase() + words.slice(1);
}

/** The label and number of an item; an ordinal below 1 is read as 1. */
export function friendlyName(
  skill: string | null,
  itemType: string,
  ordinal: number,
): FriendlyName {
  const label = labelOf(skill, itemType);
  const place = Number.isInteger(ordinal) && ordinal > 0 ? ordinal : 1;
  return { label, ordinal: place, name: `${label} ${place}` };
}

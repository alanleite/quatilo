// A stored value as the page shows it to read, not as JSON: records as keys
// and values, lists in order, content hashes and times recognised so the page
// can offer to open a content or show a time in its own words.

export type Readable =
  | Readonly<{ kind: "empty" }>
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "hash"; text: string }>
  | Readonly<{ kind: "time"; text: string }>
  | Readonly<{ kind: "number"; text: string }>
  | Readonly<{ kind: "boolean"; text: string }>
  | Readonly<{ kind: "list"; items: readonly Readable[] }>
  | Readonly<{
      kind: "record";
      entries: readonly Readonly<{ key: string; value: Readable }>[];
    }>;

/** Deeper than this, a value shows as its JSON text. */
export const readableDepth = 8;

const hashPattern = /^sha256:[0-9a-f]{64}$/;
const timePattern =
  /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(:\d{2}(\.\d{1,9})?)?(Z|[+-]\d{2}(:?\d{2})?)?$/;

export const isContentHashText = (text: string): boolean =>
  hashPattern.test(text);

export const isTimeText = (text: string): boolean =>
  timePattern.test(text) && !Number.isNaN(Date.parse(text));

/** How the page shows `value`: its kind and parts, never throwing on any shape. */
export function readableOf(value: unknown, depth = 0): Readable {
  if (value === null || value === undefined) return { kind: "empty" };
  if (typeof value === "string") {
    if (isContentHashText(value)) return { kind: "hash", text: value };
    if (isTimeText(value)) return { kind: "time", text: value };
    return { kind: "text", text: value };
  }
  if (typeof value === "number" || typeof value === "bigint")
    return { kind: "number", text: String(value) };
  if (typeof value === "boolean")
    return { kind: "boolean", text: value ? "true" : "false" };
  if (depth >= readableDepth) return { kind: "text", text: safeJson(value) };
  if (Array.isArray(value))
    return {
      kind: "list",
      items: value.map((item) => readableOf(item, depth + 1)),
    };
  if (typeof value === "object")
    return {
      kind: "record",
      entries: Object.entries(value as Record<string, unknown>).map(
        ([key, item]) => ({ key, value: readableOf(item, depth + 1) }),
      ),
    };
  return { kind: "text", text: String(value) };
}

function safeJson(value: unknown): string {
  try {
    return JSON.stringify(value) ?? String(value);
  } catch {
    return String(value);
  }
}

// How a stored content is shown: text the page can read, or a binary shown by
// its size only.
import { mask, maskText } from "./mask.ts";
import type { ContentBytes } from "./rows.ts";

export const isContentHash = (hash: string): boolean =>
  /^sha256:[0-9a-f]{64}$/.test(hash);

export type TextFormat = "json" | "markdown" | "html" | "text";

export type ContentView =
  | Readonly<{ kind: "missing" }>
  | Readonly<{ kind: "binary"; size: number }>
  | Readonly<{
      kind: "text";
      size: number;
      format: TextFormat;
      truncated: boolean;
      text: string;
    }>;

const formatOfPath = (path: string | null): TextFormat | null => {
  const extension = (path ?? "").toLowerCase().split(".").at(-1) ?? "";
  if (extension === "md" || extension === "markdown") return "markdown";
  if (extension === "html" || extension === "htm") return "html";
  if (extension === "json") return "json";
  return null;
};

const decode = (head: Uint8Array, truncated: boolean): string | null => {
  if (head.includes(0)) return null;
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(head, {
      stream: truncated,
    });
  } catch {
    return null;
  }
};

const prettyJson = (text: string): string | null => {
  try {
    return JSON.stringify(mask(JSON.parse(text)), null, 2);
  } catch {
    return null;
  }
};

/** Decodes the first bytes of a content; `path` is a name that cited it, if any. */
export function contentView(
  content: ContentBytes | null,
  path: string | null,
): ContentView {
  if (content === null) return { kind: "missing" };
  const truncated = content.size > content.head.length;
  const text = decode(content.head, truncated);
  if (text === null) return { kind: "binary", size: content.size };
  const byPath = formatOfPath(path);
  const json = truncated || byPath === "markdown" ? null : prettyJson(text);
  const format: TextFormat =
    json !== null
      ? "json"
      : (byPath ??
        (/^\s*<(!doctype|html|head|body)\b/i.test(text) ? "html" : "text"));
  return {
    kind: "text",
    size: content.size,
    format: format === "json" && json === null ? "text" : format,
    truncated,
    text: json ?? maskText(text),
  };
}

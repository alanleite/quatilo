// Draws a stored value to read: records as keys and values, lists in order,
// a content hash as a button that opens the content, a time in the page's
// words. The shape comes from the domain (`readableOf`).
import { type Readable, readableOf } from "../../domain/readable.ts";
import { esc, when } from "./format.ts";

function node(value: Readable): string {
  switch (value.kind) {
    case "empty":
      return '<span class="rv-null">null</span>';
    case "text":
      return value.text === ""
        ? '<span class="rv-null">empty text</span>'
        : `<span class="rv-s">${esc(value.text)}</span>`;
    case "hash":
      return `<button type="button" class="rv-hash mono" data-view="${esc(value.text)}" data-path="${esc(value.text.slice(7, 19))}" title="${esc(value.text)}: open the content">${esc(value.text.slice(0, 19))}…</button>`;
    case "time":
      return `<span class="rv-t num" title="${esc(value.text)}">${esc(when(value.text))}</span>`;
    case "number":
    case "boolean":
      return `<span class="rv-n num">${esc(value.text)}</span>`;
    case "list":
      return value.items.length === 0
        ? '<span class="rv-null">empty list</span>'
        : `<ol class="rv-l">${value.items.map((item) => `<li>${node(item)}</li>`).join("")}</ol>`;
    case "record":
      return value.entries.length === 0
        ? '<span class="rv-null">empty record</span>'
        : `<dl class="rv-r">${value.entries.map((entry) => `<dt>${esc(entry.key)}</dt><dd>${node(entry.value)}</dd>`).join("")}</dl>`;
  }
}

/** `value` as readable HTML. */
export const readableHtml = (value: unknown): string => node(readableOf(value));

/**
 * A readable value with a switch to its JSON text and a button that copies
 * that text; `id` names the block for the switch.
 */
export function readableBlock(value: unknown, id: string): string {
  const json = JSON.stringify(value, null, 2) ?? "null";
  return `<div class="rv" data-rv="${esc(id)}">
    <div class="rv-tools"><button type="button" class="btn-s" data-rv-json="${esc(id)}">JSON</button><button type="button" class="btn-s" data-rv-copy="${esc(id)}">Copy JSON</button></div>
    <div class="rv-body">${readableHtml(value)}</div>
    <pre class="rv-raw" hidden>${esc(json)}</pre>
  </div>`;
}

/** Switches a readable block to JSON and back, and copies its JSON text. */
export function readableClick(target: HTMLElement): boolean {
  const toggle = target.closest<HTMLElement>("[data-rv-json]");
  const copy = target.closest<HTMLElement>("[data-rv-copy]");
  const button = toggle ?? copy;
  if (!button) return false;
  const block = button.closest<HTMLElement>(".rv");
  const raw = block?.querySelector<HTMLElement>(".rv-raw");
  const body = block?.querySelector<HTMLElement>(".rv-body");
  if (!block || !raw || !body) return true;
  if (toggle) {
    const showJson = raw.hidden;
    raw.hidden = !showJson;
    body.hidden = showJson;
    toggle.textContent = showJson ? "Readable" : "JSON";
  } else {
    navigator.clipboard?.writeText(raw.textContent ?? "").then(
      () => {
        button.textContent = "Copied";
        setTimeout(() => {
          button.textContent = "Copy JSON";
        }, 1200);
      },
      () => {
        button.textContent = "Copy failed";
      },
    );
  }
  return true;
}

import { expect, test } from "bun:test";

test("dark palette keeps text and control boundaries legible", async () => {
  const css = await Bun.file(
    new URL("../../src/adapters/page/styles/tokens.css", import.meta.url),
  ).text();
  const dark = css.split('.cz-ui[data-theme="dark"]')[1] ?? "";
  const value = (name: string) => {
    const color = dark.match(
      new RegExp(`--cz-${name}:\\s*(#[0-9a-f]{6});`),
    )?.[1];
    if (!color) throw new Error(`Missing dark token ${name}`);
    return color;
  };
  const luminance = (color: string) => {
    const channels = [1, 3, 5].map((offset) => {
      const n = Number.parseInt(color.slice(offset, offset + 2), 16) / 255;
      return n <= 0.04045 ? n / 12.92 : ((n + 0.055) / 1.055) ** 2.4;
    });
    return (
      0.2126 * (channels[0] ?? 0) +
      0.7152 * (channels[1] ?? 0) +
      0.0722 * (channels[2] ?? 0)
    );
  };
  const contrast = (foreground: string, background: string) => {
    const a = luminance(value(foreground));
    const b = luminance(value(background));
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  };
  for (const [fg, bg] of [
    ["ink", "canvas"],
    ["ink", "surface"],
    ["ink", "surface-sunken"],
    ["ink-soft", "surface"],
    ["text", "canvas"],
    ["text", "surface-sunken"],
    ["muted", "canvas"],
    ["muted", "surface"],
    ["muted", "surface-sunken"],
    ["muted", "neutral-bg"],
    ["faint", "canvas"],
    ["faint", "surface"],
    ["accent-ink", "canvas"],
    ["on-accent", "accent"],
    ["placeholder", "surface"],
    ["feedback-title", "feedback-bg"],
    ["feedback-text", "feedback-bg"],
    ["feedback-confirmed-text", "feedback-confirmed-bg"],
    ["neutral-fg", "neutral-bg"],
    ["purple-fg", "purple-bg"],
    ["green-fg", "green-bg"],
    ["amber-fg", "amber-bg"],
    ["red-fg", "red-bg"],
    ["blue-fg", "blue-bg"],
    ["peach-fg", "peach-bg"],
  ] as const) {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(4.5);
  }
  for (const [fg, bg] of [
    ["input-line", "surface"],
    ["input-line", "canvas"],
    ["input-line", "surface-sunken"],
    ["focus", "canvas"],
    ["focus", "surface"],
    ["focus", "surface-sunken"],
  ] as const) {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(3);
  }
});

test("pills, merge state, rerun notes and rename errors use only color pairs checked above", async () => {
  const css = await Bun.file(
    new URL("../../src/adapters/page/styles/app.css", import.meta.url),
  ).text();
  const rule = (selector: string) => {
    const at = css.indexOf(`${selector} {`);
    if (at < 0) throw new Error(`Missing rule ${selector}`);
    return css.slice(at, css.indexOf("}", at));
  };
  for (const [selector, tone] of [
    [".app-pill--green", "green"],
    [".app-pill--blue", "blue"],
    [".app-pill--grey", "neutral"],
    [".app-pill--red", "red"],
    [".app-merge", "neutral"],
    [".app-merge--waiting", "blue"],
    [".app-merge--merged", "green"],
    [".app-merge--not-merged", "red"],
    [".app-rerun__warning", "amber"],
    [".app-rerun__status", "blue"],
    [".app-rerun__status--started", "green"],
    [".app-rename__error", "red"],
  ] as const) {
    const body = rule(selector);
    expect(body).toContain(`background: var(--cz-${tone}-bg)`);
    expect(body).toContain(`color: var(--cz-${tone}-fg)`);
  }
  for (const selector of [".app-md__heading", ".app-merge"])
    expect(rule(selector)).not.toContain("font-family");
});

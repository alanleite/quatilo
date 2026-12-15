import { describe, expect, test } from "bun:test";
import { contentView, isContentHash } from "../../src/domain/content.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const whole = (text: string) => ({
  size: bytes(text).length,
  head: bytes(text),
});

describe("contentView", () => {
  test("an unknown hash is missing", () => {
    expect(contentView(null, null)).toEqual({ kind: "missing" });
  });

  test("JSON is pretty-printed and masked", () => {
    const view = contentView(whole('{"apiKey":"abc123","n":1}'), null);
    expect(view).toEqual({
      kind: "text",
      size: 25,
      format: "json",
      truncated: false,
      text: '{\n  "apiKey": "•••",\n  "n": 1\n}',
    });
  });

  test("Markdown and HTML are read by the path that cited them, or sniffed", () => {
    expect(contentView(whole("# Spec\n"), "spec.md")).toMatchObject({
      format: "markdown",
      text: "# Spec\n",
    });
    expect(contentView(whole("[1]"), "notes.md")).toMatchObject({
      format: "markdown",
    });
    expect(contentView(whole("<!doctype html><p>x</p>"), null)).toMatchObject({
      format: "html",
    });
    expect(contentView(whole("plain"), null)).toMatchObject({ format: "text" });
    expect(contentView(whole("not json"), "x.json")).toMatchObject({
      format: "text",
    });
  });

  test("text is masked", () => {
    const view = contentView(whole("OPENROUTER_API_KEY=or-123456\n"), "env.md");
    expect(view.kind === "text" && view.text).toBe("OPENROUTER_API_KEY=•••\n");
  });

  test("bytes with a NUL or invalid UTF-8 are binary, shown by size", () => {
    expect(
      contentView({ size: 4, head: new Uint8Array([137, 80, 0, 1]) }, "a.png"),
    ).toEqual({
      kind: "binary",
      size: 4,
    });
    expect(
      contentView({ size: 2, head: new Uint8Array([0xc3, 0x28]) }, null),
    ).toEqual({
      kind: "binary",
      size: 2,
    });
  });

  test("a truncated head is text when cut inside a character, never parsed as JSON", () => {
    const head = bytes('{"a":"é');
    const view = contentView(
      { size: 100, head: head.slice(0, head.length - 1) },
      null,
    );
    expect(view).toMatchObject({
      kind: "text",
      format: "text",
      truncated: true,
    });
  });
});

test("isContentHash", () => {
  expect(isContentHash(`sha256:${"a".repeat(64)}`)).toBe(true);
  expect(isContentHash(`sha256:${"A".repeat(64)}`)).toBe(false);
  expect(isContentHash("sha256:abc")).toBe(false);
});

import { describe, expect, test } from "bun:test";
import {
  isTimeText,
  readableDepth,
  readableOf,
} from "../../src/domain/readable.ts";

const hash = `sha256:${"a".repeat(64)}`;

describe("readableOf", () => {
  test("reads records as keys and values and lists in order", () => {
    expect(
      readableOf({ files: [{ path: "spec.md", size: 7 }], ok: true }),
    ).toEqual({
      kind: "record",
      entries: [
        {
          key: "files",
          value: {
            kind: "list",
            items: [
              {
                kind: "record",
                entries: [
                  { key: "path", value: { kind: "text", text: "spec.md" } },
                  { key: "size", value: { kind: "number", text: "7" } },
                ],
              },
            ],
          },
        },
        { key: "ok", value: { kind: "boolean", text: "true" } },
      ],
    });
  });

  test("recognises a content hash and a time, and nothing that only looks like one", () => {
    expect(readableOf(hash)).toEqual({ kind: "hash", text: hash });
    expect(readableOf(`${hash}0`).kind).toBe("text");
    expect(readableOf("2026-12-07T10:06:00.000Z")).toEqual({
      kind: "time",
      text: "2026-12-07T10:06:00.000Z",
    });
    expect(readableOf("2026-12-07 10:06:00+00").kind).toBe("time");
    expect(readableOf("2026-13-45T99:99:00Z").kind).toBe("text");
    expect(readableOf("version 2026-12-07").kind).toBe("text");
    expect(isTimeText("2026-12-07")).toBe(false);
  });

  test("reads null, undefined and numbers of any kind", () => {
    expect(readableOf(null)).toEqual({ kind: "empty" });
    expect(readableOf(undefined)).toEqual({ kind: "empty" });
    expect(readableOf(10n)).toEqual({ kind: "number", text: "10" });
  });

  test("shows values deeper than the limit as their JSON text", () => {
    const deep = Array.from({ length: readableDepth + 1 }).reduce<unknown>(
      (inner) => ({ inner }),
      "end",
    );
    let node = readableOf(deep);
    for (let level = 0; level < readableDepth; level++) {
      if (node.kind !== "record")
        throw new Error(`level ${level}: ${node.kind}`);
      node = node.entries[0]?.value ?? { kind: "empty" };
    }
    expect(node).toEqual({ kind: "text", text: '{"inner":"end"}' });
  });
});

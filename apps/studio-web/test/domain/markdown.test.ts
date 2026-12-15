import { expect, test } from "bun:test";
import {
  parseInline,
  parseMarkdown,
  safeLink,
} from "../../src/domain/markdown.ts";

test("paragraphs split on blank lines and keep single line breaks", () => {
  expect(parseMarkdown("One\ntwo\n\nThree")).toEqual([
    {
      kind: "paragraph",
      children: [
        { kind: "text", text: "One" },
        { kind: "break" },
        { kind: "text", text: "two" },
      ],
    },
    { kind: "paragraph", children: [{ kind: "text", text: "Three" }] },
  ]);
});

test("headings, bold, italic and inline code", () => {
  expect(parseMarkdown("## The **goal** is *small* and `fast`")).toEqual([
    {
      kind: "heading",
      level: 2,
      children: [
        { kind: "text", text: "The " },
        { kind: "strong", children: [{ kind: "text", text: "goal" }] },
        { kind: "text", text: " is " },
        { kind: "em", children: [{ kind: "text", text: "small" }] },
        { kind: "text", text: " and " },
        { kind: "code", text: "fast" },
      ],
    },
  ]);
});

test("underscores inside words stay text", () => {
  expect(parseInline("snake_case_name and _this_")).toEqual([
    { kind: "text", text: "snake_case_name and " },
    { kind: "em", children: [{ kind: "text", text: "this" }] },
  ]);
});

test("unclosed markers and escapes stay as written", () => {
  expect(parseInline("a * b and **c")).toEqual([
    { kind: "text", text: "a * b and **c" },
  ]);
  expect(parseInline("\\*not bold\\*")).toEqual([
    { kind: "text", text: "*not bold*" },
  ]);
});

test("ordered and unordered lists, nested by indentation", () => {
  expect(parseMarkdown("- one\n  - inner\n- two\n\n3. three\n4. four")).toEqual(
    [
      {
        kind: "list",
        ordered: false,
        start: 1,
        items: [
          {
            blocks: [
              { kind: "paragraph", children: [{ kind: "text", text: "one" }] },
              {
                kind: "list",
                ordered: false,
                start: 1,
                items: [
                  {
                    blocks: [
                      {
                        kind: "paragraph",
                        children: [{ kind: "text", text: "inner" }],
                      },
                    ],
                  },
                ],
              },
            ],
          },
          {
            blocks: [
              { kind: "paragraph", children: [{ kind: "text", text: "two" }] },
            ],
          },
        ],
      },
      {
        kind: "list",
        ordered: true,
        start: 3,
        items: [
          {
            blocks: [
              {
                kind: "paragraph",
                children: [{ kind: "text", text: "three" }],
              },
            ],
          },
          {
            blocks: [
              { kind: "paragraph", children: [{ kind: "text", text: "four" }] },
            ],
          },
        ],
      },
    ],
  );
});

test("fenced code keeps its text untouched", () => {
  expect(parseMarkdown("```ts\nconst a = **b**;\n```\nafter")).toEqual([
    { kind: "code", text: "const a = **b**;" },
    { kind: "paragraph", children: [{ kind: "text", text: "after" }] },
  ]);
});

test("links keep only http and https addresses; others become their text", () => {
  expect(parseInline("see [docs](https://example.com/a)")).toEqual([
    { kind: "text", text: "see " },
    {
      kind: "link",
      href: "https://example.com/a",
      children: [{ kind: "text", text: "docs" }],
    },
  ]);
  expect(parseInline("[bad](javascript:alert(1))")).toEqual([
    { kind: "text", text: "bad)" },
  ]);
  expect(parseInline("[x](data:text/html,hi) [y](/relative)")).toEqual([
    { kind: "text", text: "x y" },
  ]);
  expect(safeLink("http://a.test/")).toBe("http://a.test/");
  expect(safeLink("mailto:a@b.c")).toBeNull();
});

test("markup in the text is never interpreted as HTML", () => {
  expect(parseMarkdown("<script>alert(1)</script>")).toEqual([
    {
      kind: "paragraph",
      children: [{ kind: "text", text: "<script>alert(1)</script>" }],
    },
  ]);
});

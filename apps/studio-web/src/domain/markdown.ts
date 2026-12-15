export type Inline =
  | Readonly<{ kind: "text"; text: string }>
  | Readonly<{ kind: "break" }>
  | Readonly<{ kind: "strong"; children: readonly Inline[] }>
  | Readonly<{ kind: "em"; children: readonly Inline[] }>
  | Readonly<{ kind: "code"; text: string }>
  | Readonly<{ kind: "link"; href: string; children: readonly Inline[] }>;

export type ListItem = Readonly<{ blocks: readonly Block[] }>;

export type Block =
  | Readonly<{ kind: "paragraph"; children: readonly Inline[] }>
  | Readonly<{ kind: "heading"; level: number; children: readonly Inline[] }>
  | Readonly<{
      kind: "list";
      ordered: boolean;
      start: number;
      items: readonly ListItem[];
    }>
  | Readonly<{ kind: "code"; text: string }>;

export function safeLink(href: string): string | null {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.href
      : null;
  } catch {
    return null;
  }
}

function merged(nodes: readonly Inline[]): readonly Inline[] {
  let all: readonly Inline[] = [];
  for (const node of nodes) {
    const last = all.at(-1);
    if (node.kind === "text" && node.text === "") continue;
    all =
      node.kind === "text" && last?.kind === "text"
        ? [...all.slice(0, -1), { kind: "text", text: last.text + node.text }]
        : [...all, node];
  }
  return all;
}

const wordCharacter = (character: string | undefined) =>
  character !== undefined && /[\p{L}\p{N}]/u.test(character);

function closing(text: string, marker: string, from: number): number {
  for (
    let at = text.indexOf(marker, from);
    at >= 0;
    at = text.indexOf(marker, at + 1)
  ) {
    if (at === from) continue;
    if (/\s/.test(text[at - 1] ?? "")) continue;
    if (marker.length === 1 && text[at + 1] === marker) {
      at += 1;
      continue;
    }
    if (marker.startsWith("_") && wordCharacter(text[at + marker.length]))
      continue;
    return at;
  }
  return -1;
}

export function parseInline(text: string): readonly Inline[] {
  let nodes: readonly Inline[] = [];
  let plain = "";
  const flush = () => {
    if (plain !== "") nodes = [...nodes, { kind: "text", text: plain }];
    plain = "";
  };
  let i = 0;
  while (i < text.length) {
    const character = text[i] ?? "";
    if (character === "\\" && /[\\`*_[\]()#+\-.!]/.test(text[i + 1] ?? "")) {
      plain += text[i + 1];
      i += 2;
      continue;
    }
    if (character === "\n") {
      flush();
      nodes = [...nodes, { kind: "break" }];
      i += 1;
      continue;
    }
    if (character === "`") {
      const end = text.indexOf("`", i + 1);
      if (end > i + 1) {
        flush();
        nodes = [...nodes, { kind: "code", text: text.slice(i + 1, end) }];
        i = end + 1;
        continue;
      }
    }
    if (character === "*" || character === "_") {
      const double = text[i + 1] === character;
      const marker = double ? character.repeat(2) : character;
      const opens =
        !/\s/.test(text[i + marker.length] ?? " ") &&
        (character === "*" || !wordCharacter(text[i - 1]));
      const end = opens ? closing(text, marker, i + marker.length) : -1;
      if (end > i + marker.length - 1) {
        flush();
        nodes = [
          ...nodes,
          {
            kind: double ? "strong" : "em",
            children: parseInline(text.slice(i + marker.length, end)),
          },
        ];
        i = end + marker.length;
        continue;
      }
    }
    if (character === "[") {
      const label = text.indexOf("](", i + 1);
      const end = label < 0 ? -1 : text.indexOf(")", label + 2);
      if (
        label > i &&
        end > label &&
        !text.slice(i + 1, label).includes("\n")
      ) {
        const children = parseInline(text.slice(i + 1, label));
        const href = safeLink(text.slice(label + 2, end).trim());
        flush();
        if (href === null) nodes = [...nodes, ...children];
        else nodes = [...nodes, { kind: "link", href, children }];
        i = end + 1;
        continue;
      }
    }
    plain += character;
    i += 1;
  }
  flush();
  return merged(nodes);
}

const blank = (line: string) => line.trim() === "";
const indentOf = (line: string) => line.length - line.trimStart().length;
const fenceOf = (line: string) => line.match(/^\s*(`{3,}|~{3,})/)?.[1] ?? null;
const headingOf = (line: string) =>
  line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);

type Item = Readonly<{
  indent: number;
  content: number;
  ordered: boolean;
  start: number;
  text: string;
}>;

function itemOf(line: string): Item | null {
  const found = line.match(/^(\s*)([-*+]|(\d{1,9})[.)])(\s+)(.*)$/);
  if (found === null) return null;
  const [, space = "", marker = "", number, gap = "", text = ""] = found;
  return {
    indent: space.length,
    content: space.length + marker.length + Math.min(gap.length, 4),
    ordered: number !== undefined,
    start: number === undefined ? 1 : Number(number),
    text,
  };
}

const dedent = (line: string, width: number) =>
  line.slice(Math.min(indentOf(line), width));

export function parseMarkdown(source: string): readonly Block[] {
  return parseBlocks(source.replace(/\r\n?/g, "\n").split("\n"));
}

function parseBlocks(lines: readonly string[]): readonly Block[] {
  let blocks: readonly Block[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    if (blank(line)) {
      i += 1;
      continue;
    }
    const fence = fenceOf(line);
    if (fence !== null) {
      const indent = indentOf(line);
      let body: readonly string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? "").trim().startsWith(fence)) {
        body = [...body, dedent(lines[i] ?? "", indent)];
        i += 1;
      }
      i += 1;
      blocks = [...blocks, { kind: "code", text: body.join("\n") }];
      continue;
    }
    const heading = headingOf(line);
    if (heading !== null) {
      blocks = [
        ...blocks,
        {
          kind: "heading",
          level: heading[1]?.length ?? 1,
          children: parseInline(heading[2] ?? ""),
        },
      ];
      i += 1;
      continue;
    }
    const first = itemOf(line);
    if (first !== null) {
      let items: readonly ListItem[] = [];
      while (i < lines.length) {
        const item = itemOf(lines[i] ?? "");
        if (
          item === null ||
          item.indent !== first.indent ||
          item.ordered !== first.ordered
        )
          break;
        let body: readonly string[] = [item.text];
        i += 1;
        while (i < lines.length) {
          const next = lines[i] ?? "";
          if (blank(next)) {
            let ahead = i + 1;
            while (ahead < lines.length && blank(lines[ahead] ?? ""))
              ahead += 1;
            if (
              ahead < lines.length &&
              indentOf(lines[ahead] ?? "") > item.indent
            ) {
              body = [...body, ""];
              i += 1;
              continue;
            }
            break;
          }
          if (indentOf(next) <= item.indent) break;
          body = [...body, dedent(next, item.content)];
          i += 1;
        }
        items = [...items, { blocks: parseBlocks(body) }];
      }
      blocks = [
        ...blocks,
        {
          kind: "list",
          ordered: first.ordered,
          start: first.start,
          items,
        },
      ];
      continue;
    }
    let paragraph: readonly string[] = [];
    while (i < lines.length) {
      const next = lines[i] ?? "";
      if (
        blank(next) ||
        (paragraph.length > 0 &&
          (fenceOf(next) !== null ||
            headingOf(next) !== null ||
            itemOf(next) !== null))
      )
        break;
      paragraph = [...paragraph, next.trim()];
      i += 1;
    }
    blocks = [
      ...blocks,
      {
        kind: "paragraph",
        children: parseInline(paragraph.join("\n")),
      },
    ];
  }
  return blocks;
}

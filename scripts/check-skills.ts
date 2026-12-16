#!/usr/bin/env bun
// Validate the repository skills without changing them. An argument overrides
// the root, `.opencode/skills` by default.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { load } from "js-yaml";

const cursorReferences =
  /\bCursor\b|(?:~\/)?\.cursor\b|\bcursor\/plugins\b|\bcursor-team-kit\b|\b(?:AskQuestion|SubagentStop|subagent_type)\b|\bTask\s*(?:\(|\btool\b|\bsubagent\b|\bparameters\b)|\b(?:cursor-)?(?:claude|gemini|gpt)-[a-z0-9]+(?:-[a-z0-9]+)*-(?:xhigh|high|medium|low)(?:-fast)?\b/;
const intentionalProvenance = [
  "`cursor/plugins`",
  "https://github.com/cursor/plugins/tree/eb55343ae3a4756eb49fee9367d1e870992414b4/pstack",
  "do not assume a Cursor slash command exists.",
];
const root = resolve(process.argv[2] ?? ".opencode/skills");
const errors: string[] = [];
const isDirectory = (path: string) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};
const isFile = (path: string) => {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
};
function files(root: string, pattern: RegExp): string[] {
  if (!isDirectory(root)) return [];
  const found: string[] = [];
  function walk(dir: string) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = resolve(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (isFile(path) && pattern.test(entry.name)) found.push(path);
    }
  }
  walk(root);
  return found.sort();
}
function frontmatter(path: string, issues: string[]): unknown {
  const text = readFileSync(path, "utf8");
  const match = text.match(/^---\s*\r?\n([\s\S]*?)^---\s*$\r?\n?/m);
  if (match?.index !== 0) {
    issues.push(`${path}: missing or unclosed YAML frontmatter`);
    return null;
  }
  try {
    const data = load(match[1], { maxAliases: 0 });
    if (!data || typeof data !== "object" || Array.isArray(data))
      throw new Error("frontmatter must be a mapping");
    const mapping = data as Record<string, unknown>;
    for (const key of ["name", "description"]) {
      if (typeof mapping[key] !== "string" || !mapping[key].trim())
        issues.push(`${path}: ${key} must be a nonempty string`);
    }
    const name = mapping.name;
    if (
      typeof name === "string" &&
      (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) || name.length > 64)
    )
      issues.push(`${path}: invalid skill name ${JSON.stringify(name)}`);
    return name;
  } catch (error) {
    issues.push(
      `${path}: invalid YAML frontmatter (${String((error as Error).message).split("\n")[0]})`,
    );
    return null;
  }
}
if (!isDirectory(root)) {
  console.error(`Skills not found: ${root}`);
  process.exit(2);
}
const skills = files(root, /^SKILL\.md$/);
if (!skills.length) errors.push(`${root}: no SKILL.md files found`);
const ids = new Map<string, string[]>();
for (const path of skills) {
  const name = frontmatter(path, errors);
  if (typeof name === "string") {
    ids.set(name, [...(ids.get(name) ?? []), path]);
    if (name !== basename(dirname(path)))
      errors.push(
        `${path}: name ${JSON.stringify(name)} differs from directory`,
      );
  }
}
for (const [name, paths] of [...ids].sort(([a], [b]) => a.localeCompare(b))) {
  if (paths.length > 1)
    errors.push(
      `duplicate skill ID ${JSON.stringify(name)}: ${paths.join(", ")}`,
    );
}
for (const path of files(root, /\.md$/i)) {
  let fenced = false;
  for (const [index, line] of readFileSync(path, "utf8")
    .split("\n")
    .entries()) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    const location = `${path}:${index + 1}`;
    let candidate = line;
    for (const phrase of intentionalProvenance)
      candidate = candidate.replace(phrase, "");
    if (
      cursorReferences.test(candidate) &&
      !line.includes("skills-check: allow-cursor")
    )
      errors.push(`${location}: Cursor-specific reference`);
    if (fenced || /^\s*```/.test(line)) continue;
    for (const match of line.matchAll(/(?<!!)\[[^\]]+\]\(([^)]+)\)/g)) {
      let target = match[1].trim().replace(/\s+["'][^"']*["']\s*$/, "");
      if (target.startsWith("<") && target.endsWith(">"))
        target = target.slice(1, -1);
      if (
        !target ||
        target.startsWith("#") ||
        target.startsWith("/") ||
        /^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(target) ||
        line.includes("skills-check: allow-link")
      )
        continue;
      const encoded = target.split(/[?#]/, 1)[0];
      // URI::DEFAULT_PARSER.unescape in the original decodes percent-encoded
      // bytes, including UTF-8 filenames, while leaving malformed escapes alone.
      const file = encoded.replace(/(?:%[0-9a-f]{2})+/gi, (sequence) =>
        Buffer.from(sequence.replace(/%/g, ""), "hex").toString("utf8"),
      );
      const linked = resolve(dirname(path), file);
      if (!isFile(linked) && !isDirectory(linked))
        errors.push(`${location}: broken link ${target}`);
    }
  }
}
if (!errors.length) {
  console.log(
    `OK: ${skills.length} skills; frontmatter, IDs, Cursor references and relative Markdown links checked`,
  );
} else {
  for (const error of errors.sort()) console.error(error);
  console.error(`FAIL: ${errors.length} issue(s)`);
  process.exitCode = 1;
}

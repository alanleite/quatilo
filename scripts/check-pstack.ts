#!/usr/bin/env bun
// Validate the repository skills without changing them. Arguments override the
// roots: PACKAGE_ROOT GLOBAL_SKILLS_ROOT PROJECT_SKILLS_ROOT. Every skill under
// the package and project roots is official; a global skill with the same ID is
// shadowed by the repository copy, as OpenCode loads project skills last.
import { readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, resolve } from "node:path";
import { load } from "js-yaml";

const cursorReferences =
  /\bCursor\b|(?:~\/)?\.cursor\b|\bcursor\/plugins\b|\bcursor-team-kit\b|\b(?:AskQuestion|SubagentStop|subagent_type)\b|\bTask\s*(?:\(|\btool\b|\bsubagent\b|\bparameters\b)|\b(?:cursor-)?(?:claude|gemini|gpt)-[a-z0-9]+(?:-[a-z0-9]+)*-(?:xhigh|high|medium|low)(?:-fast)?\b/;
const intentionalProvenance = [
  "`cursor/plugins`",
  "https://github.com/cursor/plugins/tree/eb55343ae3a4756eb49fee9367d1e870992414b4/pstack",
  "precedence over the upstream Cursor-specific workflow below.",
  "- Discover the tools actually exposed and their schemas; do not assume Cursor",
  "  Task parameters, custom agents, plugins, `/loop`, slash commands, browser,",
  "- Ignore upstream fixed model slugs, `.cursor` model rules, forced model",
  "  unavailable rather than pretending a Cursor-only workflow ran.",
  "the adaptation takes precedence over Cursor-only instructions.",
  "do not assume a Cursor slash command exists.",
];
const expand = (path: string) =>
  resolve(
    path === "~"
      ? homedir()
      : path.startsWith("~/")
        ? `${homedir()}/${path.slice(2)}`
        : path,
  );
const [pkg, global, project] = [
  process.argv[2] ?? ".opencode/skills/pstack",
  process.argv[3] ?? "~/.config/opencode/skills",
  process.argv[4] ?? ".opencode/skills",
].map(expand);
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
if (!isDirectory(pkg)) {
  console.error(`Package not found: ${pkg}`);
  process.exit(2);
}
if (!files(pkg, /^SKILL\.md$/).length)
  errors.push(`${pkg}: no SKILL.md files found`);
const roots = [pkg, project];
const skills = [
  ...new Set(roots.flatMap((root) => files(root, /^SKILL\.md$/))),
].sort();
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
const shadowed: string[] = [];
for (const path of files(global, /^SKILL\.md$/)) {
  const name = frontmatter(path, []);
  if (typeof name === "string" && ids.has(name)) shadowed.push(path);
}
for (const [name, paths] of [...ids].sort(([a], [b]) => a.localeCompare(b))) {
  if (paths.length > 1)
    errors.push(
      `duplicate skill ID ${JSON.stringify(name)}: ${paths.join(", ")}`,
    );
}
for (const path of [
  ...new Set(roots.flatMap((root) => files(root, /\.md$/i))),
].sort()) {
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
      !line.includes("pstack-check: allow-cursor")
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
        line.includes("pstack-check: allow-link")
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
  for (const path of shadowed)
    console.log(`note: repository copy is official; shadows global ${path}`);
  console.log(
    `OK: ${skills.length} skills; frontmatter, IDs, Cursor references and relative Markdown links checked`,
  );
} else {
  for (const error of errors.sort()) console.error(error);
  console.error(`FAIL: ${errors.length} issue(s)`);
  process.exitCode = 1;
}

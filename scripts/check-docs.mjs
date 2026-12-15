import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { parse } from "parse5";

const dist = "docs/.vitepress/dist";
const ignored = new Set([
  "script",
  "style",
  "code",
  "pre",
  "svg",
  "noscript",
  "template",
]);
const markdownRemnant = /(^|\s)\\(?=\s|$)|\*\*|===|```|~~~|(^|\s)__(?=\S)/;
const findings = [];

async function htmlFiles(directory) {
  const entries = await readdir(directory, { withFileTypes: true });
  const files = await Promise.all(
    entries.map((entry) => {
      const path = join(directory, entry.name);
      return entry.isDirectory()
        ? htmlFiles(path)
        : entry.name.endsWith(".html")
          ? [path]
          : [];
    }),
  );
  return files.flat();
}

function inspect(node, file) {
  if (ignored.has(node.tagName)) return;
  if (
    node.attrs?.some(
      ({ name, value }) =>
        name === "hidden" ||
        (name === "aria-hidden" && value === "true") ||
        (name === "style" &&
          /(?:display\s*:\s*none|visibility\s*:\s*hidden)/i.test(value)),
    )
  )
    return;

  if (node.nodeName === "#text") {
    const match = markdownRemnant.exec(node.value);
    if (match) {
      const start = Math.max(0, match.index - 50);
      const end = Math.min(
        node.value.length,
        match.index + match[0].length + 70,
      );
      findings.push(
        `${relative(dist, file)}: ${JSON.stringify(node.value.slice(start, end).trim())}`,
      );
    }
  }
  for (const child of node.childNodes || []) inspect(child, file);
}

const files = await htmlFiles(dist);
if (!files.length) {
  console.error("No generated HTML pages found.");
  process.exitCode = 1;
} else {
  for (const file of files) inspect(parse(await readFile(file, "utf8")), file);
  if (findings.length) {
    console.error(`Possible Markdown remnants:\n${findings.join("\n")}`);
    process.exitCode = 1;
  } else {
    console.log(`No Markdown remnants found in ${files.length} HTML pages.`);
  }
}

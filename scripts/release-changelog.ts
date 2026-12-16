import { parseReleaseTag } from "@quatilo/release-schema";

/** A change merged to `main` since the last version: a pull request, or a commit pushed without one. */
export type Entry = Readonly<{
  key: string;
  title: string;
  url: string;
}>;

export const sections = ["added", "changed", "fixed"] as const;
export type Section = (typeof sections)[number];
/** `omit` leaves out a change that does not reach what a release ships, such as repository tooling. */
export type Classification = Readonly<Record<string, Section | "omit">>;

const titles: Readonly<Record<Section, string>> = {
  added: "Added",
  changed: "Changed",
  fixed: "Fixed",
};

/** The entries of `git log --first-parent --format=%H%x09%s`, oldest first. */
export function changelogEntries(
  log: string,
  repository: string,
): readonly Entry[] {
  return log
    .split("\n")
    .filter((line) => line.trim())
    .map((line) => {
      const [commit, ...rest] = line.split("\t");
      const subject = rest.join("\t").trim();
      if (!/^[0-9a-f]{40}$/.test(commit) || !subject)
        throw new Error(`unexpected log line: ${line}`);
      const pull = /^(.*\S)\s+\(#([1-9][0-9]*)\)$/.exec(subject);
      return pull
        ? {
            key: pull[2],
            title: pull[1],
            url: `https://github.com/${repository}/pull/${pull[2]}`,
          }
        : {
            key: commit,
            title: subject,
            url: `https://github.com/${repository}/commit/${commit}`,
          };
    })
    .toReversed();
}

/**
 * The next version under Semantic Versioning for 0.x: an added or changed
 * entry raises the minor number and resets the patch; only fixes raise the
 * patch.
 */
export function nextVersion(
  previous: string,
  classes: Classification,
): Readonly<{ version: string; bump: "minor" | "patch" }> {
  const parsed = parseReleaseTag(previous);
  if (parsed?.kind !== "stable")
    throw new Error(`${previous} is not vMAJOR.MINOR.PATCH`);
  const kinds = new Set(Object.values(classes));
  const [major, minor, patch] = parsed.parts;
  if (kinds.has("added") || kinds.has("changed"))
    return { version: `v${major}.${minor + 1}.0`, bump: "minor" };
  if (kinds.has("fixed"))
    return { version: `v${major}.${minor}.${patch + 1}`, bump: "patch" };
  throw new Error("nothing to release: every change is omitted");
}

/** The release notes: one line per change under Added, Changed and Fixed, then the comparison link. */
export function renderNotes(
  input: Readonly<{
    repository: string;
    previous: string;
    version: string;
    entries: readonly Entry[];
    classes: Classification;
  }>,
): string {
  const keys = new Set(input.entries.map((entry) => entry.key));
  const missing = [...keys].filter((key) => !(key in input.classes));
  const unknown = Object.keys(input.classes).filter((key) => !keys.has(key));
  const invalid = Object.entries(input.classes).filter(
    ([, value]) => value !== "omit" && !sections.includes(value as Section),
  );
  if (missing.length || unknown.length || invalid.length)
    throw new Error(
      [
        missing.length ? `unclassified: ${missing.join(", ")}` : "",
        unknown.length
          ? `not since ${input.previous}: ${unknown.join(", ")}`
          : "",
        invalid.length
          ? `invalid section: ${invalid.map(([key]) => key).join(", ")}`
          : "",
      ]
        .filter(Boolean)
        .join("; "),
    );
  const blocks = sections.flatMap((section) => {
    const lines = input.entries
      .filter((entry) => input.classes[entry.key] === section)
      .map((entry) =>
        /^[0-9a-f]{40}$/.test(entry.key)
          ? `- ${entry.title} ([${entry.key.slice(0, 7)}](${entry.url}))`
          : `- ${entry.title} ([#${entry.key}](${entry.url}))`,
      );
    return lines.length ? [`## ${titles[section]}\n\n${lines.join("\n")}`] : [];
  });
  const compare = `https://github.com/${input.repository}/compare/${input.previous}...${input.version}`;
  return `${blocks.join("\n\n")}\n\n**Full changelog**: [${input.previous}...${input.version}](${compare})\n`;
}

/** `owner/name` of a GitHub remote URL. */
export function repositoryOf(remote: string): string {
  const match =
    /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+?)(?:\.git)?\/?$/.exec(
      remote.trim(),
    );
  if (!match) throw new Error(`origin is not a GitHub repository: ${remote}`);
  return match[1];
}

async function plan(head: string) {
  const repository = repositoryOf(
    await Bun.$`git remote get-url origin`.text(),
  );
  const tags = (await Bun.$`git tag --list ${"v*"} --merged ${head}`.text())
    .split("\n")
    .filter((tag) => parseReleaseTag(tag)?.kind === "stable")
    .toSorted((a, b) => {
      const [x, y] = [parseReleaseTag(a), parseReleaseTag(b)];
      if (x?.kind !== "stable" || y?.kind !== "stable") return 0;
      return (
        y.parts[0] - x.parts[0] ||
        y.parts[1] - x.parts[1] ||
        y.parts[2] - x.parts[2]
      );
    });
  const previous = tags[0];
  if (!previous) throw new Error(`no version tag is an ancestor of ${head}`);
  const commit = (
    await Bun.$`git rev-parse ${`${head}^{commit}`}`.text()
  ).trim();
  const log =
    await Bun.$`git log --first-parent --format=${"%H%x09%s"} ${`${previous}..${commit}`}`.text();
  return {
    repository,
    previous,
    head: commit,
    entries: changelogEntries(log, repository),
  };
}

if (import.meta.main) {
  const [command, ...args] = process.argv.slice(2);
  try {
    if (command === "plan" && args.length === 0) {
      console.log(JSON.stringify(await plan("origin/main"), null, 2));
    } else if (command === "notes" && args.length === 3) {
      const [head, classesPath, output] = args;
      if (!/^[0-9a-f]{40}$/.test(head))
        throw new Error("the head is the full commit the plan printed");
      const planned = await plan(head);
      const classes = (await Bun.file(classesPath).json()) as Classification;
      const { version, bump } = nextVersion(planned.previous, classes);
      const notes = renderNotes({ ...planned, version, classes });
      await Bun.write(output, notes);
      console.log(
        JSON.stringify(
          { version, bump, previous: planned.previous, head: planned.head },
          null,
          2,
        ),
      );
    } else
      throw new Error(
        "usage: bun scripts/release-changelog.ts plan | notes <head> <classes.json> <notes.md>",
      );
  } catch (error) {
    console.error(
      `Release changelog failed: ${Error.isError(error) ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

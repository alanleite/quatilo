import { expect, test } from "bun:test";
import {
  changelogEntries,
  nextVersion,
  renderNotes,
  repositoryOf,
} from "./release-changelog";

const [a, b, c] = ["a", "b", "c"].map((digit) => digit.repeat(40));
const repository = "example/quatilo";
const log = [
  `${a}\tArtifact tags and flow history in the artifact list (#21)`,
  `${b}\tCreate CNAME`,
  `${c}\tFind a published stable version (as a predecessor) (#11)`,
].join("\n");
const entries = changelogEntries(`${log}\n`, repository);

test("each pull request and each commit pushed without one is an entry, oldest first", () => {
  expect(entries).toEqual([
    {
      key: "11",
      title: "Find a published stable version (as a predecessor)",
      url: "https://github.com/example/quatilo/pull/11",
    },
    {
      key: b,
      title: "Create CNAME",
      url: `https://github.com/example/quatilo/commit/${b}`,
    },
    {
      key: "21",
      title: "Artifact tags and flow history in the artifact list",
      url: "https://github.com/example/quatilo/pull/21",
    },
  ]);
  expect(changelogEntries("", repository)).toEqual([]);
  expect(() => changelogEntries("abc\tsubject", repository)).toThrow(
    "unexpected log line",
  );
});

test("an addition or change raises the minor version, only fixes the patch", () => {
  expect(nextVersion("v0.1.1", { "21": "added", "11": "fixed" })).toEqual({
    version: "v0.2.0",
    bump: "minor",
  });
  expect(nextVersion("v0.9.3", { "21": "changed", "11": "omit" })).toEqual({
    version: "v0.10.0",
    bump: "minor",
  });
  expect(nextVersion("v0.1.1", { "11": "fixed", "21": "omit" })).toEqual({
    version: "v0.1.2",
    bump: "patch",
  });
  expect(() => nextVersion("v0.1.1", { "21": "omit" })).toThrow(
    "nothing to release",
  );
  expect(() => nextVersion("v0.1", { "21": "added" })).toThrow(
    "vMAJOR.MINOR.PATCH",
  );
});

test("the notes group one line per change and link the comparison", () => {
  const classes = { "11": "fixed", [b]: "omit", "21": "added" } as const;
  expect(
    renderNotes({
      repository,
      previous: "v0.1.1",
      version: "v0.2.0",
      entries,
      classes,
    }),
  ).toBe(`## Added

- Artifact tags and flow history in the artifact list ([#21](https://github.com/example/quatilo/pull/21))

## Fixed

- Find a published stable version (as a predecessor) ([#11](https://github.com/example/quatilo/pull/11))

**Full changelog**: [v0.1.1...v0.2.0](https://github.com/example/quatilo/compare/v0.1.1...v0.2.0)
`);
  expect(
    renderNotes({
      repository,
      previous: "v0.1.1",
      version: "v0.1.2",
      entries,
      classes: { "11": "omit", [b]: "changed", "21": "omit" },
    }),
  ).toContain(
    `## Changed\n\n- Create CNAME ([bbbbbbb](https://github.com/example/quatilo/commit/${b}))`,
  );
});

test("every change is classified once, into a known section", () => {
  const render = (classes: Record<string, string>) => () =>
    renderNotes({
      repository,
      previous: "v0.1.1",
      version: "v0.2.0",
      entries,
      classes: classes as never,
    });
  expect(render({ "11": "fixed", "21": "added" })).toThrow(
    `unclassified: ${b}`,
  );
  expect(
    render({ "11": "fixed", [b]: "omit", "21": "added", "9": "added" }),
  ).toThrow("not since v0.1.1: 9");
  expect(render({ "11": "security", [b]: "omit", "21": "added" })).toThrow(
    "invalid section: 11",
  );
});

test("the repository comes from a GitHub remote", () => {
  for (const remote of [
    "https://github.com/alanleite/quatilo.git",
    "https://github.com/alanleite/quatilo",
    "git@github.com:alanleite/quatilo.git",
    "ssh://git@github.com/alanleite/quatilo.git\n",
  ])
    expect(repositoryOf(remote)).toBe("alanleite/quatilo");
  expect(() => repositoryOf("https://gitlab.com/a/b.git")).toThrow(
    "not a GitHub repository",
  );
});

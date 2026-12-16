// The session's pull-request.json and the description the Runner composes
// from it and the requester's text (specs/110-reopen-step).
import { describe, expect, test } from "bun:test";
import {
  type PullRequestText,
  parsePullRequestFile,
  pullRequestBody,
  pullRequestBodyMaxLength,
  pullRequestFileMaxBytes,
  pullRequestText,
} from "../../src/domain/code.ts";

const bytes = (text: string) => new TextEncoder().encode(text);
const file = (value: unknown) => bytes(JSON.stringify(value));

const run = { runId: "item-1", attempt: 2 };

const requested: PullRequestText = {
  title: "fix: Payment fails on Safari",
  links:
    "- [Artifact art-7f3a](https://studio.example/#/artifacts/art-7f3a)\n- [plan, version 2](https://studio.example/#/flow-runs/run-1/steps/plan/versions/2)",
  footer: "Execution run exec-1, step implement, attempt 1. Opened by Quatilo.",
};

describe("pull-request.json", () => {
  test("a summary and checks are read, trimmed", () => {
    expect(
      parsePullRequestFile(
        file({
          summary: "  Fixes the Safari payment.\n",
          checks: [" bun test: 120 pass ", "bun run lint: clean"],
        }),
      ),
    ).toEqual({
      summary: "Fixes the Safari payment.",
      checks: ["bun test: 120 pass", "bun run lint: clean"],
    });
  });

  test("missing checks are none", () => {
    expect(parsePullRequestFile(file({ summary: "Done." }))).toEqual({
      summary: "Done.",
      checks: [],
    });
  });

  test("the limits are inclusive", () => {
    const parsed = parsePullRequestFile(
      file({
        summary: "s".repeat(20_000),
        checks: Array.from({ length: 50 }, () => "c".repeat(500)),
      }),
    );
    expect(parsed?.summary.length).toBe(20_000);
    expect(parsed?.checks.length).toBe(50);
  });

  test.each([
    ["not UTF-8", new Uint8Array([0x7b, 0xff, 0x7d])],
    ["not JSON", bytes("summary: done")],
    ["a list", file(["Done."])],
    ["no summary", file({ checks: ["ok"] })],
    ["a blank summary", file({ summary: " \n ", checks: [] })],
    ["a summary that is not text", file({ summary: 3 })],
    ["a summary too long", file({ summary: "s".repeat(20_001) })],
    ["checks that are not a list", file({ summary: "s", checks: "ok" })],
    ["too many checks", file({ summary: "s", checks: Array(51).fill("ok") })],
    ["a blank check", file({ summary: "s", checks: ["ok", "  "] })],
    ["a check of two lines", file({ summary: "s", checks: ["a\nb"] })],
    ["a check with a carriage return", file({ summary: "s", checks: ["a\r"] })],
    ["a check too long", file({ summary: "s", checks: ["c".repeat(501)] })],
    ["a check that is not text", file({ summary: "s", checks: [1] })],
    ["an unknown key", file({ summary: "s", checks: [], title: "t" })],
    [
      "more bytes than the limit",
      bytes(
        JSON.stringify({ summary: "s" }) + " ".repeat(pullRequestFileMaxBytes),
      ),
    ],
  ])("%s is invalid", (_, content) => {
    expect(parsePullRequestFile(content)).toBeNull();
  });
});

describe("the pull request's description", () => {
  test("summary, approved work, checks and footer, in that order", () => {
    expect(
      pullRequestBody(requested, {
        summary: "Fixes the **Safari** payment.\n\nThe form now waits.",
        checks: ["bun test: 120 pass", "bun run lint: clean"],
      }),
    ).toBe(
      [
        "## Summary",
        "",
        "Fixes the **Safari** payment.",
        "",
        "The form now waits.",
        "",
        "## Approved work",
        "",
        "- [Artifact art-7f3a](https://studio.example/#/artifacts/art-7f3a)",
        "- [plan, version 2](https://studio.example/#/flow-runs/run-1/steps/plan/versions/2)",
        "",
        "## Checks",
        "",
        "- bun test: 120 pass",
        "- bun run lint: clean",
        "",
        "---",
        "",
        "Execution run exec-1, step implement, attempt 1. Opened by Quatilo.",
      ].join("\n"),
    );
  });

  test("no file: a line says the session wrote no summary and reported no checks", () => {
    const body = pullRequestBody(requested, null);
    expect(body).toStartWith("## Summary\n\nThe session wrote no summary.\n\n");
    expect(body).toContain("## Checks\n\nThe session reported no checks.\n\n");
    expect(body).toContain("## Approved work\n\n- [Artifact art-7f3a]");
  });

  test("a summary with no checks says so", () => {
    expect(
      pullRequestBody(requested, { summary: "Done.", checks: [] }),
    ).toContain("## Summary\n\nDone.\n\n## Approved work");
    expect(
      pullRequestBody(requested, { summary: "Done.", checks: [] }),
    ).toContain("## Checks\n\nThe session reported no checks.\n\n---");
  });

  test("no links names no approved work", () => {
    expect(pullRequestBody({ ...requested, links: " \n" }, null)).toContain(
      "## Approved work\n\nNo approved work was named.\n\n## Checks",
    );
  });

  test("a summary that would pass the limit is cut, with a note, and the whole fits", () => {
    const session = {
      summary: "word ".repeat(30),
      checks: ["bun test: 120 pass"],
    };
    const whole = pullRequestBody(requested, session);
    const limit = whole.length - 40;
    const body = pullRequestBody(requested, session, limit);
    expect(body.length).toBeLessThanOrEqual(limit);
    expect(body).toContain(
      `\n\n*The summary was cut here to keep the description within GitHub's ${limit.toLocaleString("en-US")} characters.*\n\n## Approved work`,
    );
    expect(body).toContain("- bun test: 120 pass");
    expect(body).toEndWith(requested.footer);
  });

  test("the largest file and request fit GitHub's limit", () => {
    const body = pullRequestBody(
      {
        ...requested,
        links: "l".repeat(20_000),
        footer: "f".repeat(1_000),
      },
      {
        summary: "s".repeat(20_000),
        checks: Array.from({ length: 50 }, () => "c".repeat(500)),
      },
    );
    expect(body.length).toBeLessThanOrEqual(pullRequestBodyMaxLength);
    expect(body).toContain("*The summary was cut here");
    expect(body).toEndWith("f".repeat(1_000));
  });

  test("a cut never leaves half a surrogate pair", () => {
    const session = { summary: "😀".repeat(200), checks: [] };
    const whole = pullRequestBody(requested, session);
    for (const less of [1, 2, 3, 4]) {
      const body = pullRequestBody(
        requested,
        session,
        whole.length - 60 - less,
      );
      expect(body).not.toMatch(/[\ud800-\udbff](?![\udc00-\udfff])/);
    }
  });
});

describe("the pull request's text", () => {
  test("the requester's title and the composed body; a found one is updated only with a valid file", () => {
    const session = { summary: "Done.", checks: ["bun test: 3 pass"] };
    expect(
      pullRequestText({
        run,
        branch: "quatilo/art-1",
        pullRequest: requested,
        session,
      }),
    ).toEqual({
      title: "fix: Payment fails on Safari",
      body: pullRequestBody(requested, session),
      update: true,
    });
    expect(
      pullRequestText({
        run,
        branch: "quatilo/art-1",
        pullRequest: requested,
        session: null,
      }),
    ).toEqual({
      title: "fix: Payment fails on Safari",
      body: pullRequestBody(requested, null),
      update: false,
    });
  });
});

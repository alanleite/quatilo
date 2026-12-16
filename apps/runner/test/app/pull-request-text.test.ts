// runStep's pull request text on the fakes (specs/110-reopen-step): the
// requester's title and links, the session's pull-request.json, the footer;
// a found pull request is updated only when both are there, and nothing about
// the file or the update fails an otherwise good step.
import { describe, expect, test } from "bun:test";
import {
  type PullRequestText,
  pullRequestBody,
  type Service,
} from "../../src/domain/code.ts";
import type { StepRequest } from "../../src/domain/request.ts";
import {
  createFakeCodeHost,
  type FakeCodeHost,
} from "../../src/testing/code-host.fake.ts";
import {
  createFakeRepositories,
  type FakeRepositories,
} from "../../src/testing/repositories.fake.ts";
import { type Harness, harness, makeRequest } from "./harness.ts";

const branch = "quatilo/art-7f3a";
const folder = (attempt: number) => `/runs/run-7f3a-${attempt}`;
const outcomeJson = '{"outcome":"done","reason":"implemented"}\n';

const requested: PullRequestText = {
  title: "fix: Payment fails on Safari",
  links:
    "- [Artifact art-7f3a](https://studio.example/#/artifacts/art-7f3a)\n- [plan, version 2](https://studio.example/#/flow-runs/run-1/steps/plan/versions/2)",
  footer: "Execution run exec-1, step implement, attempt 1.",
};

const sessionFile = {
  summary: "Waits for Safari's payment sheet before submitting the form.",
  checks: ["bun test: 120 pass", "bun run lint: clean"],
};

const service = (repository: string): Service => ({
  version: 1,
  id: "web",
  repository,
  branch: "main",
  dependsOn: [],
});

/** One attempt over a shared remote and code host. */
function attempt(
  shared: Readonly<{
    repositories: FakeRepositories;
    codeHost: FakeCodeHost;
    remote: string;
  }>,
  number: number,
  pullRequest: PullRequestText | undefined,
): Harness {
  return harness({
    request: makeRequest({
      attempt: number,
      code: {
        branch,
        prepare: "continue",
        ...(pullRequest === undefined ? {} : { pullRequest }),
      },
    } as Partial<StepRequest>),
    services: [service(shared.remote)],
    repositories: shared.repositories,
    codeHost: shared.codeHost,
  });
}

/** The session writes the outcome, an edit and, when given, pull-request.json. */
function session(
  h: Harness,
  number: number,
  edit: string,
  pullRequestJson?: string,
) {
  h.onSnapshot(async (call) => {
    if (call !== 1) return;
    h.plantFile("output/files/outcome.json", outcomeJson);
    if (pullRequestJson !== undefined)
      h.plantFile("output/files/pull-request.json", pullRequestJson);
    await h.repositories.tree.write(folder(number), "web", "a.txt", edit);
  });
}

async function shared() {
  const repositories = createFakeRepositories();
  const codeHost = createFakeCodeHost();
  const remote = await repositories.remote({ "a.txt": "a\n" });
  return { repositories, codeHost, remote };
}

describe("runStep: the pull request's text (spec 110)", () => {
  test("a new pull request gets the requester's title and the composed description", async () => {
    const s = await shared();
    const h = attempt(s, 1, requested);
    session(h, 1, "one\n", JSON.stringify(sessionFile));
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    expect(await s.codeHost.text(s.remote, 1)).toEqual({
      title: requested.title,
      body: pullRequestBody(requested, sessionFile),
    });
    expect(s.codeHost.calls()).toMatchObject([{ update: true }]);
    // The file is also one more output file.
    expect(h.result().output?.files.map((f) => f.path)).toContain(
      "pull-request.json",
    );
  });

  test("a later attempt with a valid file sets the title and description again, so its checks replace the earlier ones", async () => {
    const s = await shared();
    const first = attempt(s, 1, requested);
    session(first, 1, "one\n", JSON.stringify(sessionFile));
    await first.run();
    const validation = {
      summary: "Validated the change.",
      checks: ["bun run test:integration: 40 pass"],
    };
    const later = {
      ...requested,
      footer: "Execution run exec-1, step validate, attempt 1.",
    };
    const second = attempt(s, 2, later);
    session(second, 2, "two\n", JSON.stringify(validation));
    await second.run();
    expect(second.result().outcome).toBe("succeeded");
    expect(second.eventsOf("run.pull-request-ready")).toMatchObject([
      { number: 1, opened: false },
    ]);
    expect(await s.codeHost.text(s.remote, 1)).toEqual({
      title: requested.title,
      body: pullRequestBody(later, validation),
    });
  });

  test.each([
    ["writes no file", undefined],
    ["writes an invalid file", '{"summary": ""}'],
    ["writes a file that is not JSON", "Summary: done"],
  ])(
    "a later session that %s leaves the open pull request as it was and still succeeds",
    async (_, written) => {
      const s = await shared();
      const first = attempt(s, 1, requested);
      session(first, 1, "one\n", JSON.stringify(sessionFile));
      await first.run();
      const second = attempt(s, 2, { ...requested, title: "Another title" });
      session(second, 2, "two\n", written);
      await second.run();
      expect(second.result().outcome).toBe("succeeded");
      expect(s.codeHost.calls().at(-1)).toMatchObject({ update: false });
      expect(await s.codeHost.text(s.remote, 1)).toEqual({
        title: requested.title,
        body: pullRequestBody(requested, sessionFile),
      });
    },
  );

  test("a new pull request from a session that wrote no valid file says it wrote no summary", async () => {
    const s = await shared();
    const h = attempt(s, 1, requested);
    session(h, 1, "one\n", '{"summary": "ok", "checks": ["two\\nlines"]}');
    await h.run();
    expect(h.result().outcome).toBe("succeeded");
    const text = await s.codeHost.text(s.remote, 1);
    expect(text?.title).toBe(requested.title);
    expect(text?.body).toBe(pullRequestBody(requested, null));
    expect(text?.body).toStartWith(
      "## Summary\n\nThe session wrote no summary.",
    );
  });

  test("an update the code host refuses keeps the pull request found and the step succeeds", async () => {
    const s = await shared();
    const first = attempt(s, 1, requested);
    session(first, 1, "one\n", JSON.stringify(sessionFile));
    await first.run();
    s.codeHost.refuseUpdates();
    const second = attempt(s, 2, requested);
    session(second, 2, "two\n", JSON.stringify({ summary: "Second." }));
    await second.run();
    expect(second.result().outcome).toBe("succeeded");
    expect(second.result().code?.repositories).toMatchObject([
      { pullRequest: { number: 1 } },
    ]);
    expect(s.codeHost.calls().at(-1)).toMatchObject({ update: true });
    expect((await s.codeHost.text(s.remote, 1))?.body).toBe(
      pullRequestBody(requested, sessionFile),
    );
  });

  test("a request without pullRequest, from an older requester, keeps the old text and never updates, whatever the session wrote", async () => {
    const s = await shared();
    const first = attempt(s, 1, undefined);
    session(first, 1, "one\n", JSON.stringify(sessionFile));
    await first.run();
    const second = attempt(s, 2, undefined);
    session(second, 2, "two\n", JSON.stringify(sessionFile));
    await second.run();
    expect(second.result().outcome).toBe("succeeded");
    expect(s.codeHost.calls().map((c) => c.update)).toEqual([false, false]);
    expect(await s.codeHost.text(s.remote, 1)).toEqual({
      title: `Quatilo: ${branch}`,
      body: `Opened by the Quatilo Runner for the artifact's branch \`${branch}\`, after the run ${first.request.runId}, attempt 1.`,
    });
  });
});

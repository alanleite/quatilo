// The pull request's title and body parts a code session receives, and the
// comment a reopening leaves (specs/110-reopen-step).
import { describe, expect, test } from "bun:test";
import {
  pullRequestText as pullRequestSchema,
  pullRequestTitleMaxLength,
} from "@quatilo/contracts";
import type {
  ApprovedVersion,
  ArtifactFact,
} from "../../src/domain/approval.ts";
import {
  artifactTags,
  artifactTitle,
  cut,
  latestExecutionRun,
  pullRequestLinks,
  pullRequestText,
  pullRequestTitle,
  reopenComment,
  startedByReopening,
  studioWebUrlOf,
} from "../../src/domain/pull-request.ts";

const prefixes = { feature: "feat:", hotfix: "fix:" };

const version = (
  step: string,
  n: number,
  flowRun = "fr-1",
): ApprovedVersion => ({
  name: `change-${step}`,
  flow: "change",
  step,
  flowRun,
  version: n,
  files: [],
});

let order = 0;
const fact = (
  type: string,
  payload: Record<string, unknown>,
  flowRun: string | null = "fr-1",
): ArtifactFact => {
  order += 1;
  return {
    id: `f-${order}`,
    order,
    type,
    flowRun,
    actorKind: "person",
    actorId: "ana",
    payload,
  };
};

describe("the pull request's title", () => {
  test("the first of the artifact's sorted tags with a prefix chooses it", () => {
    expect(
      pullRequestTitle({
        artifact: "a1",
        title: "Payment fails on Safari",
        tags: ["urgent", "hotfix", "feature"],
        prefixes,
      }),
    ).toBe("feat: Payment fails on Safari");
    expect(
      pullRequestTitle({
        artifact: "a1",
        title: "Payment fails on Safari",
        tags: ["hotfix"],
        prefixes,
      }),
    ).toBe("fix: Payment fails on Safari");
  });

  test("no tag with a prefix, or no prefixes at all, leaves the title alone", () => {
    expect(
      pullRequestTitle({
        artifact: "a1",
        title: "Payment fails on Safari",
        tags: ["urgent"],
        prefixes,
      }),
    ).toBe("Payment fails on Safari");
    expect(
      pullRequestTitle({
        artifact: "a1",
        title: "Payment fails on Safari",
        tags: ["hotfix"],
        prefixes: {},
      }),
    ).toBe("Payment fails on Safari");
  });

  test("an artifact without a title is named by its id", () => {
    expect(
      pullRequestTitle({ artifact: "a1", title: null, tags: [], prefixes }),
    ).toBe("Artifact a1");
    expect(
      pullRequestTitle({
        artifact: "a1",
        title: " \n ",
        tags: ["hotfix"],
        prefixes,
      }),
    ).toBe("fix: Artifact a1");
  });

  test("it is one line, cut to 256 characters without splitting a surrogate pair", () => {
    const long = pullRequestTitle({
      artifact: "a1",
      title: `Line one\r\nline two ${"x".repeat(400)}`,
      tags: ["feature"],
      prefixes,
    });
    expect(long.length).toBe(pullRequestTitleMaxLength);
    expect(long.startsWith("feat: Line one line two x")).toBe(true);
    const emoji = `${"y".repeat(pullRequestTitleMaxLength - 1)}😀`;
    const cutTitle = pullRequestTitle({
      artifact: "a1",
      title: emoji,
      tags: [],
      prefixes,
    });
    expect(cutTitle).toBe("y".repeat(pullRequestTitleMaxLength - 1));
    expect(cut("ab😀", 3)).toBe("ab");
    expect(cut("ab😀", 4)).toBe("ab😀");
  });
});

describe("the links to the approved work", () => {
  const versions = [version("spec", 1), version("plan", 3, "fr-2")];

  test("with the Studio web app's address, Markdown links to the artifact and each version", () => {
    expect(
      pullRequestLinks({
        artifact: "a1",
        title: "Pay [beta] fails",
        versions,
        studioWebUrl: "https://studio.example.com",
      }),
    ).toBe(
      [
        "- Artifact: [Pay \\[beta\\] fails](https://studio.example.com/#/artifacts/a1)",
        "- [change / spec, version 1](https://studio.example.com/#/flow-runs/fr-1/steps/spec/versions/1)",
        "- [change / plan, version 3](https://studio.example.com/#/flow-runs/fr-2/steps/plan/versions/3)",
      ].join("\n"),
    );
  });

  test("without it, the same lines as text with their ids", () => {
    expect(
      pullRequestLinks({
        artifact: "a1",
        title: null,
        versions,
        studioWebUrl: null,
      }),
    ).toBe(
      [
        "- Artifact: Artifact a1 (a1)",
        "- change / spec, version 1 (flow run fr-1)",
        "- change / plan, version 3 (flow run fr-2)",
      ].join("\n"),
    );
  });

  test("too many versions are left out with a line, within the contract's limit", () => {
    const many = Array.from({ length: 400 }, (_, i) =>
      version(`step-${i}`, 1, "10000000-0000-4000-8000-000000000001"),
    );
    const links = pullRequestLinks({
      artifact: "a1",
      title: "T",
      versions: many,
      studioWebUrl: "https://studio.example.com",
    });
    expect(links.length).toBeLessThanOrEqual(20_000);
    expect(links).toMatch(/- and \d+ more not listed$/);
  });
});

describe("the whole text", () => {
  test("title, links and footer pass the session.run contract", () => {
    const text = pullRequestText({
      artifact: "a1",
      context: {
        title: "Payment fails on Safari",
        tags: ["hotfix"],
        studioWebUrl: "https://studio.example.com",
      },
      prefixes,
      versions: [version("spec", 1)],
      executionRun: "run-1",
      step: "implement",
      attempt: 3,
    });
    expect(text).toEqual({
      title: "fix: Payment fails on Safari",
      links: [
        "- Artifact: [Payment fails on Safari](https://studio.example.com/#/artifacts/a1)",
        "- [change / spec, version 1](https://studio.example.com/#/flow-runs/fr-1/steps/spec/versions/1)",
      ].join("\n"),
      footer: "Quatilo execution run run-1, step implement, attempt 3",
    });
    expect(pullRequestSchema.safeParse(text).success).toBe(true);
  });
});

describe("what a dispatch reads from the artifact's facts", () => {
  test("the title: the last title change or flow run finish that carries one", () => {
    expect(artifactTitle([])).toBeNull();
    const finished = fact("flow-run.finished", {
      flow: "change",
      title: "First",
    });
    const older = fact("flow-run.finished", { flow: "change" });
    expect(artifactTitle([finished, older])).toBe("First");
    const renamed = fact("artifact.title-changed", { title: "Renamed" });
    expect(artifactTitle([finished, renamed])).toBe("Renamed");
    const none = fact("flow-run.finished", { flow: "change", title: null });
    expect(artifactTitle([none, renamed])).toBeNull();
    const again = fact("artifact.title-changed", { title: "Again" });
    expect(artifactTitle([again, none])).toBe("Again");
  });

  test("the tags: those of the last change, sorted", () => {
    expect(artifactTags([])).toEqual([]);
    expect(
      artifactTags([
        fact("artifact.tags-changed", { tags: ["feature"] }),
        fact("artifact.tags-changed", { tags: ["urgent", "hotfix"] }),
      ]),
    ).toEqual(["hotfix", "urgent"]);
  });

  test("a flow run a reopening started, and the latest execution run", () => {
    const reopened = fact("step.reopened", {
      step: "plan",
      newFlowRun: "fr-2",
    });
    expect(startedByReopening([reopened], "fr-2")).toBe(true);
    expect(startedByReopening([reopened], "fr-1")).toBe(false);
    expect(latestExecutionRun([reopened])).toBeNull();
    const runs = [
      fact("execution-run.started", {
        executionRun: "r1",
        branch: "quatilo/a",
      }),
      fact(
        "execution-run.started",
        { executionRun: "r2", branch: "quatilo/a" },
        "fr-2",
      ),
    ];
    expect(latestExecutionRun(runs)).toEqual({
      executionRun: "r2",
      flowRun: "fr-2",
      branch: "quatilo/a",
    });
  });
});

describe("the Studio web app's address", () => {
  test("absent, valid with its trailing slash trimmed, or invalid and absent", () => {
    expect(studioWebUrlOf({})).toEqual({ url: null, problem: null });
    expect(studioWebUrlOf({ QUATILO_STUDIO_WEB_URL: " " })).toEqual({
      url: null,
      problem: null,
    });
    expect(
      studioWebUrlOf({ QUATILO_STUDIO_WEB_URL: "https://studio.example.com/" }),
    ).toEqual({ url: "https://studio.example.com", problem: null });
    expect(
      studioWebUrlOf({ QUATILO_STUDIO_WEB_URL: "http://127.0.0.1:4393/app" }),
    ).toEqual({ url: "http://127.0.0.1:4393/app", problem: null });
    for (const bad of [
      "studio.example.com",
      "ftp://studio.example.com",
      "https://user:secret@studio.example.com",
      "https://studio.example.com/#/",
      "https://studio.example.com/?a=1",
    ]) {
      const read = studioWebUrlOf({ QUATILO_STUDIO_WEB_URL: bad });
      expect(read.url).toBeNull();
      expect(read.problem).toContain("QUATILO_STUDIO_WEB_URL");
      expect(read.problem).not.toContain("secret");
    }
  });
});

describe("the comment on a pull request a reopening closes", () => {
  test("who reopened which step of which flow, with the link when the address is set", () => {
    expect(
      reopenComment({
        person: "ana",
        step: "plan",
        flow: "change",
        newFlowRun: "fr-2",
        studioWebUrl: "https://studio.example.com",
      }),
    ).toBe(
      "Closed by Quatilo: ana reopened the step plan of the flow change, so this pull request no longer matches approved work. The step: https://studio.example.com/#/flow-runs/fr-2/steps/plan",
    );
    expect(
      reopenComment({
        person: "ana",
        step: "plan",
        flow: "change",
        newFlowRun: "fr-2",
        studioWebUrl: null,
      }),
    ).toBe(
      "Closed by Quatilo: ana reopened the step plan of the flow change, so this pull request no longer matches approved work.",
    );
  });
});

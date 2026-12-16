// What the Orchestrator says of the pull requests a code session ensures,
// and of the ones a reopening closes (specs/110-reopen-step): the title from
// the artifact's title and tags, the links to the approved work under the
// Studio web app's address, the footer naming the execution run and the
// attempt, and the comment left on a pull request a reopening closes.
import {
  type PullRequestText,
  pullRequestTitleMaxLength,
} from "@quatilo/contracts";
import { z } from "zod";
import type { ApprovedVersion, ArtifactFact } from "./approval.ts";
import type { Unreachable } from "./merge.ts";

/**
 * What the code host answered to closing a pull request with a comment: it
 * closed it, with why the comment failed when it did, or it refused or did
 * not answer. A pull request already closed counts as closed.
 */
export type CloseAnswer =
  | Readonly<{ closed: true; commentProblem: string | null }>
  | Readonly<{ refused: string }>
  | Unreachable;

/** What the code host answered to deleting a branch; a branch already gone counts as deleted. */
export type DeleteAnswer =
  | "deleted"
  | Readonly<{ refused: string }>
  | Unreachable;

/** The workspace `.env` variable that holds the Studio web app's address. */
export const studioWebUrlVariable = "QUATILO_STUDIO_WEB_URL";

/** The most the links may hold, as `session.run` allows. */
export const linksMaxLength = 20_000;

/** What a dispatch reads of the artifact and the workspace for a code session. */
export type PullRequestContext = Readonly<{
  /** The artifact's title, or null while it has none. */
  title: string | null;
  /** The artifact's tags, sorted. */
  tags: readonly string[];
  /** The Studio web app's address without a trailing slash, or null. */
  studioWebUrl: string | null;
}>;

const lineBreaks = /\r\n|[\r\n\u2028\u2029\u0085\v\f]/g;

/** The text on one line, its line breaks as spaces, trimmed. */
const oneLine = (text: string): string => text.replace(lineBreaks, " ").trim();

/** The first `max` UTF-16 units of the text, never half a surrogate pair. */
export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  const head = text.slice(0, max);
  const last = head.charCodeAt(head.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? head.slice(0, -1) : head;
}

/**
 * The artifact's title by fact order: the last `artifact.title-changed`, or
 * the `title` of a later `flow-run.finished` that carries the key; null
 * when the last of them says it has none.
 */
export function artifactTitle(facts: readonly ArtifactFact[]): string | null {
  const last = facts
    .toSorted((a, b) => a.order - b.order)
    .findLast(
      (f) =>
        f.type === "artifact.title-changed" ||
        (f.type === "flow-run.finished" && Object.hasOwn(f.payload, "title")),
    );
  const title = last?.payload.title;
  return typeof title === "string" && oneLine(title) !== "" ? title : null;
}

/** The artifact's tags, sorted: those of its last `artifact.tags-changed`. */
export function artifactTags(
  facts: readonly ArtifactFact[],
): readonly string[] {
  const tags = facts
    .toSorted((a, b) => a.order - b.order)
    .findLast((f) => f.type === "artifact.tags-changed")?.payload.tags;
  return Array.isArray(tags)
    ? tags.filter((t): t is string => typeof t === "string").toSorted()
    : [];
}

/** Whether a `step.reopened` of the artifact started the flow run. */
export const startedByReopening = (
  facts: readonly ArtifactFact[],
  flowRun: string,
): boolean =>
  facts.some(
    (f) => f.type === "step.reopened" && f.payload.newFlowRun === flowRun,
  );

const webUrl = z.url({ protocol: /^https?$/ });

/**
 * The Studio web app's address from the workspace's `.env`, without a
 * trailing slash: null when the variable is absent or empty, and a problem
 * when it is not an http or https address without credentials, query or
 * fragment, which counts as absent.
 */
export function studioWebUrlOf(
  env: Readonly<Record<string, string>>,
): Readonly<{ url: string | null; problem: string | null }> {
  const raw = (env[studioWebUrlVariable] ?? "").trim();
  if (raw === "") return { url: null, problem: null };
  const invalid = {
    url: null,
    problem: `${studioWebUrlVariable} in the workspace's .env is not an http or https address without credentials, query or fragment; pull requests name the approved work without links`,
  };
  if (!webUrl.safeParse(raw).success) return invalid;
  const parsed = new URL(raw);
  if (
    parsed.username !== "" ||
    parsed.password !== "" ||
    parsed.search !== "" ||
    parsed.hash !== "" ||
    raw.includes("#") ||
    raw.includes("?")
  )
    return invalid;
  return { url: raw.replace(/\/+$/, ""), problem: null };
}

/** The context a dispatch reads from the artifact's facts and the address. */
export const pullRequestContextOf = (
  facts: readonly ArtifactFact[],
  studioWebUrl: string | null,
): PullRequestContext => ({
  title: artifactTitle(facts),
  tags: artifactTags(facts),
  studioWebUrl,
});

/** The artifact's name in a pull request: its title, or `Artifact <id>`. */
export const artifactName = (artifact: string, title: string | null): string =>
  title === null || oneLine(title) === ""
    ? `Artifact ${artifact}`
    : oneLine(title);

/**
 * The pull request's title: the artifact's name, after the prefix of the
 * first of its sorted tags the execution maps and a space, on one line and
 * cut to the contract's 256 characters.
 */
export function pullRequestTitle(
  input: Readonly<{
    artifact: string;
    title: string | null;
    tags: readonly string[];
    prefixes: Readonly<Record<string, string>>;
  }>,
): string {
  const name = artifactName(input.artifact, input.title);
  const tag = input.tags
    .toSorted()
    .find((t) => Object.hasOwn(input.prefixes, t));
  const prefix = tag === undefined ? "" : oneLine(input.prefixes[tag] ?? "");
  const title = prefix === "" ? name : `${prefix} ${name}`;
  return cut(title, pullRequestTitleMaxLength).trimEnd();
}

/** Text for a Markdown link's label: its brackets and backslashes escaped. */
const label = (text: string): string => text.replace(/[\\[\]]/g, "\\$&");

const segment = encodeURIComponent;

/** A link to a step of a flow run in the Studio web app. */
export const studioStepUrl = (
  base: string,
  flowRun: string,
  step: string,
): string => `${base}/#/flow-runs/${segment(flowRun)}/steps/${segment(step)}`;

/**
 * The Markdown list of the artifact and every approved version the session
 * receives: links under the Studio web app's address, or the same lines as
 * text with their ids when there is none. Lines that would pass the
 * contract's limit are left out, with a line saying how many.
 */
export function pullRequestLinks(
  input: Readonly<{
    artifact: string;
    title: string | null;
    versions: readonly ApprovedVersion[];
    studioWebUrl: string | null;
  }>,
): string {
  const base = input.studioWebUrl;
  const name = cut(
    artifactName(input.artifact, input.title),
    pullRequestTitleMaxLength,
  );
  const artifactLine =
    base === null
      ? `- Artifact: ${name} (${input.artifact})`
      : `- Artifact: [${label(name)}](${base}/#/artifacts/${segment(input.artifact)})`;
  const versionLines = input.versions.map((v) => {
    const text = `${v.flow} / ${v.step}, version ${v.version}`;
    return base === null
      ? `- ${text} (flow run ${v.flowRun})`
      : `- [${label(text)}](${studioStepUrl(base, v.flowRun, v.step)}/versions/${v.version})`;
  });
  const lines = [artifactLine, ...versionLines];
  const over = lines.findIndex(
    (_, i) => lines.slice(0, i + 1).join("\n").length > linksMaxLength - 100,
  );
  const kept = over === -1 ? lines : lines.slice(0, over);
  const left = lines.length - kept.length;
  return left === 0
    ? kept.join("\n")
    : [...kept, `- and ${left} more not listed`].join("\n");
}

/** The footer that names the execution run, the step and its attempt. */
export const pullRequestFooter = (
  executionRun: string,
  step: string,
  attempt: number,
): string =>
  `Quatilo execution run ${executionRun}, step ${step}, attempt ${attempt}`;

/** The title, links and footer of a code session's `pullRequest`. */
export function pullRequestText(
  input: Readonly<{
    artifact: string;
    context: PullRequestContext;
    prefixes: Readonly<Record<string, string>>;
    versions: readonly ApprovedVersion[];
    executionRun: string;
    step: string;
    attempt: number;
  }>,
): PullRequestText {
  return {
    title: pullRequestTitle({
      artifact: input.artifact,
      title: input.context.title,
      tags: input.context.tags,
      prefixes: input.prefixes,
    }),
    links: pullRequestLinks({
      artifact: input.artifact,
      title: input.context.title,
      versions: input.versions,
      studioWebUrl: input.context.studioWebUrl,
    }),
    footer: pullRequestFooter(input.executionRun, input.step, input.attempt),
  };
}

/**
 * The comment on a pull request a reopening closes: who reopened which step
 * of which flow, and the link to the step in Studio when its address is
 * set. The reason stays in Studio, behind the link.
 */
export function reopenComment(
  input: Readonly<{
    person: string;
    step: string;
    flow: string;
    newFlowRun: string;
    studioWebUrl: string | null;
  }>,
): string {
  const sentence = `Closed by Quatilo: ${input.person} reopened the step ${input.step} of the flow ${input.flow}, so this pull request no longer matches approved work.`;
  return input.studioWebUrl === null
    ? sentence
    : `${sentence} The step: ${studioStepUrl(input.studioWebUrl, input.newFlowRun, input.step)}`;
}

/** The artifact's latest execution run, from its last `execution-run.started`. */
export function latestExecutionRun(
  facts: readonly ArtifactFact[],
): Readonly<{ executionRun: string; flowRun: string; branch: string }> | null {
  const started = facts
    .toSorted((a, b) => a.order - b.order)
    .findLast((f) => f.type === "execution-run.started");
  if (started === undefined) return null;
  const { executionRun, branch } = started.payload;
  return typeof executionRun === "string" &&
    typeof branch === "string" &&
    started.flowRun !== null
    ? { executionRun, flowRun: started.flowRun, branch }
    : null;
}

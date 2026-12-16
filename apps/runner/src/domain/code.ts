// Code sessions (specs/015-runner-repositories): the checks of a code request
// against the workspace's services and the configuration, the repositories
// to prepare, whether each repository is pushed and gets a pull request, the
// texts the Runner composes, the file the session reads and the report in the
// result. Git and the code host stay behind the Repositories and CodeHost
// ports; these decisions take what they observed as data.
import type {
  CodeReport,
  CodeRequest,
  PrepareMode,
  PullRequestText,
  Service,
} from "@quatilo/contracts";
import { z } from "zod";
import type { RunRef } from "./names.ts";

export type { CodeReport, CodeRequest, PrepareMode, PullRequestText, Service };

/** One repository to prepare: the service's id, where Git reaches it and its base branch. */
export type Target = Readonly<{
  service: string;
  repository: string;
  base: string;
  signedCommits?: true;
}>;

/** A repository prepared in the run folder (data-model.md Prepared). */
export type Prepared = Target &
  Readonly<{
    /** The branch's remote head recorded for this attempt; null when it did not exist. */
    branchHead: string | null;
    /** The base branch's remote head at preparation. */
    baseHead: string;
    /** Files left with their conflict marked by an update. */
    conflicts: readonly string[];
  }>;

export type PullRequest = Readonly<{ number: number; url: string }>;

/** What publishing did in one repository. */
export type Published = Readonly<{
  service: string;
  /** The branch's head after the step. */
  head: string;
  pushed: boolean;
  pullRequest: PullRequest | null;
}>;

/** Where a working tree is inside the container. */
export const repositoryPath = (service: string): string =>
  `/run/repos/${service}`;

/** The run folder's file the session reads, relative to the run folder. */
export const repositoriesFilePath = "input/repositories.json";

/** The repositories of the services, in the services' order. */
export const targetsOf = (services: readonly Service[]): readonly Target[] =>
  services.map((s) => ({
    service: s.id,
    repository: s.repository,
    base: s.branch,
    ...(s.signedCommits === true ? { signedCommits: true as const } : {}),
  }));

/**
 * Why a code request cannot run (research R13): the Runner has no code host
 * configured, the workspace declares no service, or the branch is a base
 * branch. The services' own problems come from `validateServices`.
 */
export function codeProblems(
  code: CodeRequest,
  services: readonly Service[],
  configured: boolean,
): readonly string[] {
  return [
    ...(configured
      ? []
      : [
          "code: this Runner has no code configuration, so it runs no code session",
        ]),
    ...(services.length === 0
      ? ["code: the workspace's services/ declares no service"]
      : []),
    ...services
      .filter((s) => s.branch === code.branch)
      .map(
        (s) =>
          `code.branch: ${code.branch} is the base branch of the service ${s.id}; the Runner never pushes to a base branch`,
      ),
  ];
}

export function readCodeProblems(
  selection: Readonly<{ services?: readonly string[] }>,
  services: readonly Service[],
  configured: boolean,
): readonly string[] {
  return [
    ...(configured ? [] : ["readCode: no code configuration"]),
    ...(services.length === 0 ? ["readCode: no services declared"] : []),
    ...(selection.services ?? [])
      .filter((id) => !services.some((s) => s.id === id))
      .map((id) => `readCode: unknown service ${id}`),
  ];
}

/** The commit the report starts from: the branch's head, or the base's where it did not exist. */
export const startCommit = (prepared: Prepared): string =>
  prepared.branchHead ?? prepared.baseHead;

/**
 * Whether the head after the commit is pushed (research R7): when it differs
 * from the branch's remote head, or, where the branch did not exist, from the
 * base's head, so an unchanged repository with no branch creates none.
 */
export const shouldPush = (prepared: Prepared, head: string): boolean =>
  head !== startCommit(prepared);

/**
 * Whether the repository's pull request is ensured (spec FR-016): its branch
 * exists after the pushes and holds commits its base does not.
 */
export const needsPullRequest = (
  prepared: Prepared,
  pushed: boolean,
  ahead: boolean,
): boolean => (pushed || prepared.branchHead !== null) && ahead;

/** The author and committer of the Runner's commits. */
export const commitAuthor = (
  runner: string,
): Readonly<{ name: string; email: string }> => ({
  name: "Quatilo Runner",
  email: `${runner}@runner.quatilo.invalid`,
});

/** The message of a step's commit, composed from the request (spec FR-013). */
export const commitMessage = (
  input: Readonly<{ run: RunRef; skill: string; runner: string }>,
): string =>
  `${input.skill}: run ${input.run.runId}, attempt ${input.run.attempt}\n\nCommitted by the Quatilo Runner ${input.runner} with what the session changed.\n`;

/**
 * The file a code session may write in its output folder for the pull
 * requests' description (specs/110-reopen-step), relative to `output/files/`:
 * `{ "summary": "<Markdown>", "checks": ["<one line>", ...] }`.
 */
export const pullRequestFile = "pull-request.json";

/** The largest `pull-request.json` the Runner reads; a larger one is invalid. */
export const pullRequestFileMaxBytes = 1_048_576;

/** The most characters GitHub accepts in a pull request's description. */
export const pullRequestBodyMaxLength = 65_536;

const oneLine = /^[^\r\n]+$/;
const nonBlank = (text: string): boolean => text.trim() !== "";

const sessionPullRequestSchema = z.strictObject({
  summary: z.string().max(20_000).refine(nonBlank),
  checks: z
    .array(z.string().max(500).regex(oneLine).refine(nonBlank))
    .max(50)
    .default([]),
});

/** What the session wrote in `pull-request.json`, parsed. */
export type SessionPullRequest = Readonly<{
  summary: string;
  checks: readonly string[];
}>;

/**
 * The session's `pull-request.json`, or null when its bytes are not UTF-8,
 * not JSON or not the file's shape: a summary of 1 to 20,000 characters
 * that is not blank, and at most 50 checks, each one line of 1 to 500
 * characters that is not blank. Missing checks are none. An invalid file
 * never fails the step.
 */
export function parsePullRequestFile(
  bytes: Uint8Array,
): SessionPullRequest | null {
  if (bytes.byteLength > pullRequestFileMaxBytes) return null;
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    return null;
  }
  const parsed = sessionPullRequestSchema.safeParse(value);
  return parsed.success
    ? {
        summary: parsed.data.summary.trim(),
        checks: parsed.data.checks.map((c) => c.trim()),
      }
    : null;
}

/** The text and whether an existing pull request gets it (spec 110). */
export type PullRequestTexts = Readonly<{
  title: string;
  body: string;
  /** Whether an open pull request the Runner finds gets this title and body. */
  update: boolean;
}>;

const cutNote = (limit: number) =>
  `\n\n*The summary was cut here to keep the description within GitHub's ${String(limit).replace(/\B(?=(\d{3})+(?!\d))/g, ",")} characters.*`;

/** The first `length` UTF-16 units of `text`, never ending in half a surrogate pair. */
const cutAt = (text: string, length: number): string => {
  const cut = text.slice(0, Math.max(0, length));
  const last = cut.charCodeAt(cut.length - 1);
  return last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
};

/**
 * The description of the pull requests, from the requester's text and what
 * the session wrote (spec 110): the summary, the links to the approved work,
 * the checks and the footer, in that order. The summary is cut, with a note,
 * when the whole would pass GitHub's limit.
 */
export function pullRequestBody(
  text: PullRequestText,
  session: SessionPullRequest | null,
  limit: number = pullRequestBodyMaxLength,
): string {
  const links =
    text.links.trim() === ""
      ? "No approved work was named."
      : text.links.trim();
  const checks =
    session === null || session.checks.length === 0
      ? "The session reported no checks."
      : session.checks.map((c) => `- ${c}`).join("\n");
  const compose = (summary: string) =>
    [
      `## Summary\n\n${summary}`,
      `## Approved work\n\n${links}`,
      `## Checks\n\n${checks}`,
      `---\n\n${text.footer}`,
    ].join("\n\n");
  const summary = session?.summary ?? "The session wrote no summary.";
  const whole = compose(summary);
  if (whole.length <= limit) return whole;
  const room = limit - compose("").length - cutNote(limit).length;
  return compose(`${cutAt(summary, room).trimEnd()}${cutNote(limit)}`);
}

/**
 * The title and body of the pull requests the Runner ensures. A request
 * with `pullRequest` (spec 110) names the title, and the body is
 * `pullRequestBody`'s; an open pull request is updated only when the session
 * also wrote a valid `pull-request.json`. A request without it, from an older
 * requester, keeps the text of research R11 and never updates.
 */
export function pullRequestText(
  input: Readonly<{
    run: RunRef;
    branch: string;
    pullRequest?: PullRequestText;
    session?: SessionPullRequest | null;
  }>,
): PullRequestTexts {
  const session = input.session ?? null;
  return input.pullRequest === undefined
    ? {
        title: `Quatilo: ${input.branch}`,
        body: `Opened by the Quatilo Runner for the artifact's branch \`${input.branch}\`, after the run ${input.run.runId}, attempt ${input.run.attempt}.`,
        update: false,
      }
    : {
        title: input.pullRequest.title,
        body: pullRequestBody(input.pullRequest, session),
        update: session !== null,
      };
}

/** The JSON of /run/input/repositories.json (contracts/step-request.md). */
export const repositoriesFile = (
  code: CodeRequest,
  prepared: readonly Prepared[],
): string =>
  `${JSON.stringify(
    {
      branch: code.branch,
      prepare: code.prepare,
      repositories: prepared.map((p) => ({
        service: p.service,
        path: repositoryPath(p.service),
        base: p.base,
        branchExisted: p.branchHead !== null,
        conflicts: p.conflicts,
      })),
    },
    null,
    2,
  )}\n`;

/** The result's report, one entry per prepared repository (spec FR-017). */
export function codeReport(
  branch: string,
  prepared: readonly Prepared[],
  published: readonly Published[],
): CodeReport {
  return {
    branch,
    repositories: prepared.map((p) => {
      const done = published.find((q) => q.service === p.service);
      if (done === undefined)
        throw new Error(`no publishing record for the service ${p.service}`);
      return {
        service: p.service,
        startCommit: startCommit(p),
        endCommit: done.head,
        pushed: done.pushed,
        pullRequest: done.pullRequest,
      };
    }),
  };
}

/** Whether `path` is `folder` or lies inside it; both absolute, links already resolved. */
export const isInside = (path: string, folder: string): boolean => {
  const trimmed = folder.endsWith("/") ? folder.slice(0, -1) : folder;
  return path === trimmed || path.startsWith(`${trimmed}/`);
};

/**
 * Why the token file or the cache folder cannot be used (spec FR-021): it
 * lies inside a folder some container mounts. Nor may the runs folder lie
 * inside a folder a container mounts whole, such as the workspace, since its
 * run folders hold each repository's Git data (spec FR-012). Paths are real
 * paths.
 */
export function mountProblems(
  input: Readonly<{
    tokenFile: string;
    cacheFolder: string;
    runsFolder?: string;
    mounted: Readonly<Record<string, string>>;
  }>,
): readonly string[] {
  return Object.entries(input.mounted).flatMap(([label, folder]) => [
    ...(input.runsFolder !== undefined &&
    label !== "runs folder" &&
    isInside(input.runsFolder, folder)
      ? [
          `configuration runsFolder: ${input.runsFolder} lies inside the ${label} ${folder}, which a container mounts whole, so code sessions would see the run folders' Git data`,
        ]
      : []),
    ...(isInside(input.tokenFile, folder)
      ? [
          `configuration code.tokenFile: ${input.tokenFile} lies inside the ${label} ${folder}, which a container mounts`,
        ]
      : []),
    ...(isInside(input.cacheFolder, folder)
      ? [
          `configuration code.cacheFolder: ${input.cacheFolder} lies inside the ${label} ${folder}, which a container mounts`,
        ]
      : []),
  ]);
}

/** Git's version is at least 2.32 (research R10), from `git --version`'s output. */
export function gitVersionProblem(output: string): string | null {
  const found = /git version (\d+)\.(\d+)/.exec(output);
  if (found === null)
    return `the machine's Git did not report its version: ${output.trim() || "no output"}`;
  const major = Number(found[1]);
  const minor = Number(found[2]);
  return major > 2 || (major === 2 && minor >= 32)
    ? null
    : `the machine's Git is ${major}.${minor}; code sessions need 2.32 or later`;
}

/** A failure a Git command or the code host reported, with why. */
export type CodeFailed = Readonly<{ kind: "failed"; reason: string }>;

/** What preparing one repository gave. */
export type PrepareResult =
  | (Readonly<{ kind: "prepared" }> & Prepared)
  | CodeFailed;

/** What committing one repository after the session gave. */
export type CommitResult =
  | Readonly<{
      kind: "committed" | "unchanged";
      /** The head after the commit, or the checked-out commit when unchanged. */
      head: string;
      /** Whether the head holds commits the base's head does not. */
      ahead: boolean;
    }>
  /** The working tree's root is no longer a directory, or Git metadata is outside its ignored paths. */
  | Readonly<{ kind: "invalid"; problems: readonly string[] }>
  | CodeFailed;

/** What pushing one repository gave: `moved` when the remote refused the prepared head. */
export type PushResult =
  | Readonly<{ kind: "pushed" }>
  | Readonly<{ kind: "moved" }>
  | CodeFailed;

/** The repository's open pull request, found or just opened. */
export type PullRequestResult =
  | (Readonly<{ kind: "found" | "opened" }> & PullRequest)
  | CodeFailed;

/**
 * The owner and name of a repository on the code host (research R11): the
 * last two segments of its path, without `.git`, for an HTTPS URL, an SSH
 * address such as `git@github.com:owner/name.git`, or a local path.
 */
export function ownerAndName(
  repository: string,
): Readonly<{ owner: string; name: string }> | null {
  const path = repository
    .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, "")
    .replace(/^[^/:]+@[^:/]+:/, "")
    .replace(/\.git\/?$/, "")
    .replace(/\/+$/, "");
  const segments = path.split(/[/:]/).filter((s) => s !== "");
  const owner = segments[segments.length - 2];
  const name = segments[segments.length - 1];
  return owner === undefined || name === undefined ? null : { owner, name };
}

/**
 * Git's environment-only configuration that sends the token to an HTTPS
 * repository's host (research R10), or none for any other repository.
 */
export function gitCredential(
  repository: string,
  token: string,
  encode: (text: string) => string,
): Readonly<Record<string, string>> {
  if (!repository.startsWith("https://")) return {};
  const origin = /^https:\/\/[^/]+/.exec(repository)?.[0] ?? repository;
  return {
    GIT_CONFIG_COUNT: "1",
    GIT_CONFIG_KEY_0: `http.${origin}/.extraheader`,
    GIT_CONFIG_VALUE_0: `AUTHORIZATION: basic ${encode(`x-access-token:${token}`)}`,
  };
}

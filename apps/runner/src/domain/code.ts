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
  Service,
} from "@quatilo/contracts";
import type { RunRef } from "./names.ts";

export type { CodeReport, CodeRequest, PrepareMode, Service };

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

/** The title and body of a pull request the Runner opens (research R11). */
export const pullRequestText = (
  input: Readonly<{ run: RunRef; branch: string }>,
): Readonly<{ title: string; body: string }> => ({
  title: `Quatilo: ${input.branch}`,
  body: `Opened by the Quatilo Runner for the artifact's branch \`${input.branch}\`, after the run ${input.run.runId}, attempt ${input.run.attempt}.`,
});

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

# Data model: The Runner works across repositories

Types are TypeScript, `readonly` in the domain. Contracts are in [contracts/](./contracts/).

## Shared (`packages/contracts`)

- **CodeRequest**: `{ branch: BranchName; prepare: "continue" | "update" | "from-scratch" }`, optional `code` of `StepRequest` and of the `session.run` payload; `prepare` defaults to `continue`.
- **BranchName**: the pattern of contracts/step-request.md.
- **Service**: `{ version: 1; id: SafeName; repository: string; branch: BranchName; dependsOn: readonly SafeName[] }`.
- **ServicesRead**: `validateServices(files: { file: string; value: unknown }[])` returns `{ kind: "services"; services: Service[] }`, sorted by `id`, or `{ kind: "services-refused"; problems: string[] }`.
- **CodeReport**: `{ branch; repositories: { service; startCommit; endCommit; pushed; pullRequest: { number; url } | null }[] }`, optional `code` of `StepResult`, only on `succeeded`.

## Runner domain (`apps/runner/src/domain/code.ts`)

- **CodeConfig** (in `RunnerConfig.code`): `{ tokenFile; cacheFolder; apiUrl }`.
- **Target**: `{ service; repository; base }`, one per service, in the services' order.
- **Prepared**: `{ service; repository; base; branchHead: string | null; baseHead; conflicts: string[] }`. `branchHead` is the remote head recorded for the attempt, `null` when the branch did not exist. The working tree was checked out from `branchHead`, or from `baseHead` for an absent branch and for `from-scratch`; the report's start commit is always `branchHead ?? baseHead`.
- **codeProblems(request, services | refused, configured)**: the refusal reasons of R13.
- **shouldPush(prepared, head)**: `head !== (prepared.branchHead ?? prepared.baseHead)`.
- **needsPullRequest(prepared, pushed, ahead)**: `(pushed || prepared.branchHead !== null) && ahead`, where `ahead` says the head holds commits the base's head does not.
- **commitMessage(request, runner)** and **pullRequestText(request)**.
- **repositoriesFile(request, prepared[])**: the JSON of `/run/input/repositories.json`.
- **codeReport(branch, prepared[], published[])**.

## Observation

Two fields join the observation, both `notNeeded` for an artifact session:

- `repositories`: `prepared` | `failed` | `notNeeded` | `unknown`; `failed` gives `repository-failed`. Order: after `folderWrite`.
- `publish`: `published` | `invalid` | `moved` | `repositoryFailed` | `codeHostFailed` | `skipped` | `notNeeded` | `unknown`; `invalid` gives `output-invalid`, `moved` `branch-moved`, `repositoryFailed` `repository-failed`, `codeHostFailed` `code-host-failed`. Order: after `output`. Good values: `published`, `notNeeded`.

## Ports

```ts
type Repositories = {
  prepare(input: { folder: string; target: Target; branch: string; prepare: Prepare; signal: AbortSignal }):
    Promise<Prepared | { kind: "failed"; reason: string }>;
  commit(input: { folder: string; service: string; message: string; signal: AbortSignal }):
    Promise<{ kind: "committed" | "unchanged"; head: string; ahead: boolean } | { kind: "invalid"; problems: string[] } | { kind: "failed"; reason: string }>;
  push(input: { folder: string; service: string; repository: string; branch: string; commit: string; expected: string | null; signal: AbortSignal }):
    Promise<"pushed" | "moved" | { kind: "failed"; reason: string }>;
};

type CodeHost = {
  ensurePullRequest(input: { repository: string; branch: string; base: string; title: string; body: string }):
    Promise<{ kind: "found" | "opened"; number: number; url: string } | { kind: "failed"; reason: string }>;
};
```

`folder` is the run folder; the adapter keeps the working tree at `repos/<service>` and Git data at `git/<service>`. The author is the adapter's, from the Runner's name, given when it is created.

## Run folder

```text
<runsFolder>/<runId>-<attempt>/
  runner.json
  versions/  input/input.json  output/files/     as before
  input/repositories.json                         code runs: mounted read-only at /run/input/repositories.json
  repos/<service>/                                code runs: each mounted writable at /run/repos/<service>
  git/<service>/                                  code runs: never mounted
<cacheFolder>/<sha256(repository)[0..32]>.git     bare clone, gc.auto=0
```

# Implementation Plan: Fast rounds, explained by the workspace

**Branch**: `012-round-speed` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

## Summary

Studio stops writing a round's instructions: it sends the workspace's round text, when `studio.yaml` names one, followed by the round's request as JSON, which now carries the paths of every version's files and the output folder. The example workspace gets a round text and explicit skills. The Runner polls OpenCode's readiness and the run's snapshots more often and settles on a shorter span. Studio records, from the Runner's `run.validated` fact, which Runner holds a round's attempt, and the web app shows the running time, the Runner and a retry. `scripts/time-rounds.ts` measures rounds through `quatilo up`.

## Technical Context

Bun and TypeScript, PostgreSQL, the ports and adapters of `docs/architecture/code.md`; nothing new. The Runner's contract (`packages/contracts`, step request and result) does not change: `session.instructions` is still a non-empty string and `input` is still written to `input.json`.

## Constitution Check

- I. Platform, Not Methodology: what a round is told moves from code to the workspace, so each company writes its own. Pass.
- II. AI Builds, People Decide: nothing about approvals changes. Pass.
- IV. Deterministic Validation: every change has a deterministic test (fakes, fake clock, fixture renders); the timing script measures, it does not judge. Pass.
- VI. Isolated sessions: the container, mounts and access do not change; the Runner still judges nothing. Pass.
- VII. API-first: the step's round data reaches the web app through the same API. Pass.
- VIII. Evidence: before/after numbers from the script, labelled as measured on the maintainer's machine. Pass.
- IX. Simplicity: one optional key in `studio.yaml`, one Workspace function, two columns, two constants. Pass.

## Design

### Studio: the round's request (`apps/studio`)

- `domain/workspace.ts`: `studio.yaml` takes an optional `instructions`, a relative path checked with `filePathProblem` of `packages/contracts`. `parseOptions` returns the session defaults and the path.
- `ports.ts` / `adapters/folder-workspace.ts` / fake / contract: `Workspace.text(path)` reads a UTF-8 file of the workspace, or says why it cannot; the folder adapter refuses a file a link takes outside the workspace.
- `app/context.ts`: `readOptions` reads the named file each time and gives `StudioOptions` with `instructions: string | null`, the text; a file that cannot be read is a problem of the workspace, which fails the round at once as `beginRound` already does.
- `domain/round.ts`: `instructions()` is removed. `roundWork` builds the request as before plus `files` (absolute paths under `/run/versions/<name>/`) on each finished step and each history entry, and `output: "/run/output/files"`; the instructions are `text.trimEnd()`, a blank line and `JSON.stringify(request)`, or the JSON alone.

### Studio: who holds the round (`apps/studio`)

- `sql/schema.sql`: `round_items` gains `attempt integer` and `runner text`, both null until a Runner takes the item. Staging's database is outside this repository: the pull request gives its operator the two `alter table quatilo.round_items add column if not exists` statements, to apply before Studio is updated there.
- `domain/run.ts`: `RoundItem` gains `attempt` and `runner`.
- `domain/decisions.ts`: `recordAttemptStart(artifact, { workItem, attempt, runner })` sets them on the round's current item when the attempt is newer than the recorded one; anything else decides nothing.
- `app/handle-fact.ts`: a `run.validated` fact, with `causedBy` the work item, `payload.attempt` and actor `runner/<name>`, goes to that decision; the change bumps the artifact's revision, so the updates stream tells clients.
- `domain/view.ts`: the step's `round` gains `startedAt` (the round's creation), `attempt` (the attempts spent on earlier work items plus the current item's attempt, at least 1), `attemptLimit` (`roundAttempts`, 3) and `runner`.

### Runner (`apps/runner`)

- `app/run-step.ts`: `readyPollMs` 100; `pollMs` 250 and `settleMs` 500: the wait ends on a finished snapshot when the streak of finished snapshots started at least `settleMs` before it.
- `adapters/opencode-session.ts`: `ready` compares the agents twice 200 ms apart.

### Studio web app (`apps/studio-web`)

- `domain/api.ts` and the fake: the round's new fields.
- `domain/step-page.ts`: the writing state decides the lines: time running (from `startedAt` and the page's clock), the Runner or waiting for one, and from attempt 2 a quiet retry line.
- `adapters/page/screens/Step.tsx`: renders them; a one-second timer refreshes the time while writing, never shown below zero when the browser's clock is behind Studio's.

### Example workspace (`examples/workspace`)

- `round.md`, named in `studio.yaml`, explains a round: the request's shape, what to write, who reads it, the language rule.
- Every skill says which part of the request to read, what each field holds, when to ask and which files to write.

### Docs

`docs/architecture/studio.md` (what a round receives), `docs/architecture/runner.md` (the waits), `docs/product/workspace.md` (`studio.yaml` and the round text), `specs/007-studio/contracts/{workspace,round,api}.md`, `docs/status/build.md`.

## Complexity Tracking

None.

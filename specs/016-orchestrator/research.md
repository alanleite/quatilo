# Research: The Orchestrator, up to the merge

Each entry is a decision this plan takes where the spec and the pages leave the how open.

## R1. Where the Orchestrator learns what to hand a session

- Decision: Studio's `step.finished` fact gains an optional `files` list, the path and hash of every file of the finished version. The Orchestrator reads an artifact's facts by its indexed `artifact` column and builds the versions from them.
- Rationale: components talk only through events; reading Studio's tables would cross the component's boundary. The field is optional so facts stored before it still validate, and every reader keeps reading them.
- Alternatives: a read-only view of Studio's tables (couples the schemas); a new Studio fact (two facts for one moment).

## R2. Checking approvals from facts

- Decision: one pure decision, `approvedVersions(facts)`, from the artifact's `flow-run.started`, `version.recorded`, `version.approved`, `version.revision-requested` and `step.finished`. For each `step.finished`, the version it names must have a counted approval by a person, no person's last counted reaction on it may be a revision request, and no `version.recorded` of the same flow run and step may carry a higher number. Any failure names the flow, the step and the version, and refuses the whole dispatch. A finished step without `files` is refused too.
- Rationale: Studio already decided the rule when it wrote `step.finished`; the Orchestrator re-checks that the exact version it hands out is the one people approved, which is what Principle III asks at dispatch.
- Alternatives: recomputing each step's rule (needs the flow copy, which only Studio holds).

## R3. Facts from before the Orchestrator existed

- Decision: before the reader starts, the Orchestrator inserts its reader position at the last fact's number when it has none. Facts written before its first start start nothing.
- Rationale: the lead's decision; a database with history, such as staging, would otherwise start an execution for every finished `change` flow run at once.

## R4. One aggregate per execution run

- Decision: `quatilo.execution_runs` holds one row per run: id, artifact, state, and the run's whole state as `jsonb`, parsed by a strict Zod schema at the adapter's boundary; `quatilo.execution_work_items` maps each work item to its run. Loading a run locks its row; "an artifact has a run going" is a query on the state column.
- Rationale: the run is small and always read whole; Studio's many tables answer an API this delivery does not have.
- Alternatives: normalised tables per step start and pull request (more SQL, no reader yet).

## R5. The `session.run` code part

- Decision: the payload gains an optional `code: { branch, prepare }`, `prepare` being `continue`, `update` or `from-scratch`, as spec 015 describes the request (FR-004 there). The Orchestrator builds it in one domain function. Spec 015 merged with these names, and the Orchestrator uses its `session.run` schema and its `validateServices`.
- Rationale: the lead asked to build against the contract the page and spec 015 define; spec 015 was still at its spec when this plan was written.

## R6. Effects on the code host, outside transactions

- Decision: the merge watcher reads a run, observes the code host, then decides and records in one transaction with the run locked, checking the run did not change since it was read. A merge is recorded as `merging` (committed) before the call and its answer after it. A run found `merging` is first resolved by reading the pull request: merged is recorded with the merge commit the code host reports, open is merged again at the observed head, unreadable stops the run for a person.
- Rationale: an HTTP call inside a database transaction holds locks for its length and cannot be rolled back; recording intent first makes a lost answer visible after a crash (CI-003).

## R7. Ready, behind, conflict and failing

- Decision: a pull request is ready when it is open, mergeable is true, it is not behind its base, GitHub's `mergeable_state` is not `blocked` (a required check missing or pending, or another rule of the branch not met), and every check run is completed with success, neutral or skipped and every commit status is success; zero check runs and zero statuses is ready (the lead's answer). Not ready: mergeable unknown, a check queued or in progress, a status pending. Behind: GitHub's `mergeable_state` `behind`. Conflict: mergeable false or `mergeable_state` `dirty`. Failing: a check concluded failure, cancelled, timed out, action required or stale, or a status failure or error.
- Rationale: GitHub reports mergeability lazily; a check that exists and has not reported is a late signal, never success. A check the repository requires through its branch rules is one GitHub reports as `blocked` until it passes, so it is never taken for absent. A check that is not required and that GitHub has not yet created when the Orchestrator looks cannot be told apart from no check: the repository makes a check one the merge waits for by requiring it. Lists of check runs and statuses are read with `per_page=100`; a `total_count` above what was read counts as pending.

## R8. The GitHub adapter

- Decision: `fetch` on GitHub's REST API with the token as a bearer header: `GET /repos/{o}/{r}/pulls?state=open&head={o}:{branch}&base={base}`, `GET /repos/{o}/{r}/pulls/{n}`, `GET /repos/{o}/{r}/commits/{sha}/check-runs`, `GET /repos/{o}/{r}/commits/{sha}/status`, `PUT /repos/{o}/{r}/pulls/{n}/update-branch` with `expected_head_sha`, `PUT /repos/{o}/{r}/pulls/{n}/merge` with `sha`. A repository's owner and name are the last two segments of its GitHub address, as the Runner reads them; an absolute local path is accepted only with a loopback API for tests. The API's address comes from `orchestrator.yaml` (`codeHost.apiUrl`, default `https://api.github.com`). A network failure or a 5xx on merge is `unknown`; 405 and 409 are refusals.
- Rationale: six calls do not justify a client library; the address option is what GitHub Enterprise needs and what lets tests point at the stand-in.
- Unverified: the calls against real GitHub; no test reaches it.

## R9. A stand-in for GitHub in tests

- Decision: `test/integration/github-stand-in.ts` serves those six routes on `127.0.0.1` from the fake code host's state. The CodeHost contract suite runs on the fake directly and on the adapter pointed at the stand-in; the end-to-end test uses it too, with a hook that merges the branch into `main` of the local bare repository when a pull request merges.
- Rationale: the adapter's HTTP mapping is proven against the same semantics as the fake, with no network.

## R10. Playing the Runner

- Decision: `test/integration/runner-player.ts` claims `session.run` items with `@quatilo/work-queue` as the Runner does, applies a scripted edit per step in clones of local bare repositories on the request's branch (from the base where it does not exist, reset on `from-scratch`, merging the base on `update`), pushes, opens the pull request in the stand-in's state, stores `outcome.json` in the content store and finishes the attempt with a result in today's schema.
- Rationale: spec 015 builds the real path; this delivery proves the Orchestrator's side with no model call (FR-025).

## R11. The end-to-end approval comes from Studio's process

- Decision: the happy path starts Studio's real process on a fixture workspace whose `change` flow has two form steps with no skills, so people approve them through the API with no round; the failure paths write Studio's facts directly with the superuser, labelled as simulated.
- Rationale: the happy path proves the real chain of facts, `files` included; stale and mismatched approvals cannot be produced through Studio by design.

## R12. Limits of returns

- Decision: the limit of a step is the `max` of any `onFail` that names it; two `onFail` naming it with different `max` make the execution invalid; one naming it without `max` uses the declared one; a target no `onFail` gives a `max` makes the execution invalid. Every return counts in the target's count.
- Rationale: the page's "every return to a step counts in that step's one limit".

## R14. Merge last

- Decision: an execution has at most one `merge` step, and it is the last; the workspace schema refuses any other.
- Rationale: this delivery ends at the merge; a step after it has no meaning yet.

## R13. Waiting and retrying in the merge step

- Decision: the merge step observes every `mergePollSeconds` (default 30, from `orchestrator.yaml`), waits `merge.waitMinutes` (default 60), and allows three refused merges. With nothing merged, a timeout or the third refusal cancels; with something merged, a timeout, the third refusal, a conflict or a failing check stops for a person. An unreachable code host means waiting. Each entry into the merge step starts its wait and refusals again. An update of a branch is asked once per observed head: GitHub may queue it, and the pull request stays behind until the head changes. A pull request found on the first observation is later read by its number, so one closed meanwhile is noticed rather than skipped.
- Rationale: the spec's defaults; the options let tests run in seconds.

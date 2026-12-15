# Critical invariant proofs: The Runner works across repositories

Each proof broke the behavior in the working tree, ran the tests named, recorded what failed, and restored the file with `git checkout`. Run on 2026-12-08 on the development machine (macOS, Git 2.39.5), by `python3` driving `bun test`; the Git proofs ran on real Git with local bare repositories. No proof calls a model.

## CI-001a, a branch equal to a base

The base-branch check of `codeProblems` compared against another name.

- Broke: `apps/runner/src/domain/code.ts`
- Ran: `bun test apps/runner/test/domain/code.test.ts apps/runner/test/app/code-run.test.ts`
- Result: 56 pass / 2 fail
  - Failed: runStep: a code session (spec 015) > refused code requests start nothing > a branch that is a service's base branch (CI-001) [1.95ms]
  - Failed: codeProblems (research R13) > a branch equal to any service's base branch, each named (CI-001) [0.08ms]

## CI-001b, only the artifact's branch on the remote

The push also sent the commit to `refs/heads/main`.

- Broke: `apps/runner/src/adapters/git-repositories.ts`
- Ran: `bun test apps/runner/test/integration/repositories.contract.test.ts`
- Result: 19 pass / 1 fail
  - Failed: repositories contract: git with local bare repositories > a push creates the branch, and only the branch changes on the remote (CI-001) [526.96ms]

## CI-002, the prepared head

`--force-with-lease=refs/heads/<branch>:<expected>` replaced by `--force`.

- Broke: `apps/runner/src/adapters/git-repositories.ts`
- Ran: `bun test apps/runner/test/integration/repositories.contract.test.ts`
- Result: 18 pass / 2 fail
  - Failed: repositories contract: git with local bare repositories > a push on a branch that moved after preparation is refused, and the remote keeps the newer head (CI-002) [910.05ms]
  - Failed: repositories contract: git with local bare repositories > a push of a branch someone created after preparation is refused [671.03ms]

## CI-003, no Git data mounted

The container spec also mounted the run folder's `git/`. The paid `run-step` run's probe (`gitEntries` 0, `tokenFound` false) is the same proof inside a real container; it was not broken on purpose, to spend no paid request.

- Broke: `apps/runner/src/domain/container-spec.ts`
- Ran: `bun test apps/runner/test/domain/container-spec.test.ts apps/runner/test/app/code-run.test.ts`
- Result: 27 pass / 3 fail
  - Failed: runStep: a code session (spec 015) > one repository: prepared before the container, committed, pushed to the branch, pull request opened, reported [10.58ms]
  - Failed: containerSpec for a code run (spec 015) > adds one writable mount per working tree and the read-only repositories file, after the artifact mounts [0.19ms]
  - Failed: containerSpec for a code run (spec 015) > never mounts the Git data, the repos folder whole, or anything outside the run folder's own (CI-003) [0.10ms]

## CI-004, artifact sessions unchanged

The container spec received the repositories' mounts for every request, code or not.

- Broke: `apps/runner/src/app/run-step.ts`
- Ran: `bun test apps/runner/test/app/code-run.test.ts`
- Result: 23 pass / 1 fail
  - Failed: runStep: a request without code runs as before (CI-004) > no repository prepared, the same mounts, no code report [3.29ms]

## CI-005, nothing pushed unless the run succeeds

Publishing ran whenever the container was gone, without checking the session's end or the output.

- Broke: `apps/runner/src/app/run-step.ts`
- Ran: `bun test apps/runner/test/app/code-run.test.ts`
- Result: 21 pass / 3 fail
  - Failed: runStep: a code session (spec 015) > nothing is pushed unless the run would succeed (CI-005) > the main session fails [0.72ms]
  - Failed: runStep: a code session (spec 015) > nothing is pushed unless the run would succeed (CI-005) > the timeout passes [2.86ms]
  - Failed: runStep: a code session (spec 015) > nothing is pushed unless the run would succeed (CI-005) > the output holds a link [2.59ms]

## CI-005, after the code review: failed evidence and a cancel during the last push

Publishing ran without checking failures already observed, such as evidence that could not be stored, and a cancel met during the last push was not recorded after publishing. Both checks removed from `apps/runner/src/app/run-step.ts`:

- Ran: `bun test apps/runner/test/app/code-run.test.ts`
- Result: 24 pass / 2 fail
  - Failed: runStep: a code session (spec 015) > nothing is pushed unless the run would succeed (CI-005) > evidence that could not be stored: runner-failed, and nothing is pushed
  - Failed: runStep: a code session (spec 015) > nothing is pushed unless the run would succeed (CI-005) > a cancel during the only push: the push stays, and the run ends cancelled

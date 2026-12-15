# Implementation Plan: Archive artifacts safely

**Branch**: `041-archive-artifacts` | **Spec**: [spec.md](spec.md) | **Date**: 2026-12-13

## Decision and scope

Alan selected the existing archive column as the authority, replacing the previously proposed advisory-lock and coordination-event designs. Studio holds the artifact row `FOR UPDATE` to archive. When the Orchestrator starts an execution it reads the archive state with `FOR SHARE` in the same transaction as the start; an archived artifact starts nothing. Studio checks the same state inside the transaction of each artifact mutation. No new coordination event is introduced.

The V0 schema already has `archived_at` and `archived_by`; it also has a check forbidding a current flow on an archived artifact. The first ordered migration removes that check, preserves the paired archive fields, and grants the minimum access needed to perform the locked read. Never change the V0 baseline.

Archive is refused for work admitted, queued, running or held by a stopped execution, but allowed while a flow simply waits for a person. Decisions use authoritative state in the same transaction as the locked artifact, not a lagging activity projection. Preserve the user's work and the existing archive/unarchive facts.

Studio reads existing work and execution facts rather than the Orchestrator's private tables. A `run.attempt-ended` fact is associated with its artifact through its work item; the queue transition and this fact commit together. An `execution-run.started` with no corresponding `execution-run.finished` or `execution-run.cancelled` keeps the artifact busy, including when it has an `execution-run.stopped` fact. Waiting and claimed queue items are busy. Facts that can admit or apply work and have not reached their responsible reader are pending, not idle. A missing reader position is unknown, not success; a lagging reader blocks when it has a relevant fact pending.

Use PostgreSQL `READ COMMITTED`: first acquire the artifact row `FOR UPDATE`, then read blocker inputs in the order below. Never lock a reader-position row after the artifact row. A deterministic test holds archive behind an admission transaction, commits the admission, and proves the later blocker read sees it. Both idle-before-archive and busy-after-admission paths are tested.

After the fact-log ownership rule in PR #83, Studio reads queue state first and then reads relevant facts and reader positions through the fact-log port in the same transaction. A queued or claimed item remains a blocker even if it finishes during these reads; if it had already finished at the queue read, its completion fact was committed with the queue transition and is visible to the subsequent fact read. New admission holds the artifact row and cannot pass the archive lock. A lagging reader position is read without taking its lock. This ordering preserves the safety of the earlier single-statement snapshot without giving Studio access to fact-log tables.

PostgreSQL row-share locking requires more than ordinary read permission. The Studio-owned migration creates a narrowly scoped schema-owner function with a fixed search path that reads the archive state under `FOR SHARE`, and grants its execution to the components role. Test with the actual role that it can call the function but cannot update the artifact.

An admitted result must be processed before archive can succeed. If a result nevertheless reaches Studio for an archived artifact, treat it as an invariant violation: retain the fact, do not change the artifact or advance the reader, and report the failure for intervention rather than silently losing work. A late informational fact remains in the append-only log; its activity projection may appear after archival without changing the artifact, and the shared activity reader advances normally. Only an invalid event stops that reader. The archival action and its own activity entry remain visible.

## Boundaries and tests

- Studio: extend existing store and work/facts ports only as needed; update their PostgreSQL adapters, fakes and shared contract suites. Guard flow start, input, comment, reaction, retry, rename, restart and asynchronous work results. Test refusal and non-mutation.
- Orchestrator: acquire the row share lock and check the archive column before listener or restart execution admission, in the same transaction as its run and work. Cover the real component database role and the store fake/contract.
- Runner and queue: use their existing work and facts contracts to determine admitted and unfinished work. Do not introduce a new coordination event.
- Web: recover the busy state and report the error for success, refusal and a rejected request. Test a real state transition, not just static markup.
- PostgreSQL: force both lock orderings of archive versus execution start, and verify that no start happens after archive. Test empty installation and `quatilo up` on V0 data with canonical before/after hashes. Verify the paired-field constraint remains.
- Update the approved direct-read exception in `docs/architecture/decisions.md` and `docs/architecture/communication.md`, the archive rule in `docs/architecture/studio.md`, Status, and API contracts. Capture and review changed pages.

## Constitution check

The direct read is the explicitly approved exception to event-only communication; it grants no cross-component mutation. Existing approvals, isolation, event history and provider neutrality remain. Test failures, unknown status and admitted work must never silently count as idle. CI-001 and CI-002 require failure demonstrations with the guard or preservation intentionally broken. The port/adapters/fakes layout remains mandatory.

## Review and verification

Incorporate the relevant findings from the completed artifact review into the updated spec, tasks and tests. Run Spec Kit analyze/converge as applicable, the required code review, `bun run check:fast`, `bun run check` and serialized `bun run test:integration` using `/private/tmp/quatilo-integration.lock`; then open a PR without merging.

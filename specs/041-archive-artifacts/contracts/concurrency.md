# Draft concurrency contract

The 2026-12-13 decision in [the plan](../plan.md) replaces the earlier advisory-lock and coordination-event candidates: Studio archives under `FOR UPDATE`; the Orchestrator checks the existing archive column under `FOR SHARE` in the same transaction that starts an execution.

## Serialization candidates

| Operation | Existing order | Required archive interaction |
| --------- | -------------- | ---------------------------- |
| Studio flow start | Artifact row, work item, facts | Compete with archive before the artifact decision |
| Studio input, comment, reaction or retry | Artifact row, work item when produced, facts | Compete with archive and refuse if already archived |
| Studio rename or execution restart | Artifact row, facts | Compete with archive and refuse if already archived |
| Studio Runner fact reader | Reader position, artifact row, work item when produced, facts | A result waiting to be read must prevent archive |
| Orchestrator listener or restart reader | Reader position, execution row, work item, facts | Compete with archive before starting execution or admitting work |
| Orchestrator completion reader | Reader position, execution row, work item when produced, facts | An execution or an unconsumed result must prevent archive |
| Runner claim and finish | Work item, then facts | An admitted item blocks archive through its completion and result application |
| Orchestrator merge watcher | Execution row in transactions; code-host effects outside | An execution capable of an external effect must block archive |

Reader positions advance only in the transaction that applies the fact. Runner facts identify the work item by `caused_by`; they do not identify the artifact directly. Studio reads the queue first, then asks fact-log for facts associated with the artifact or those work item IDs, as [the plan](../plan.md) explains. It must not take a reader-position row lock after an artifact lock: readers already take those locks in the opposite order.

Runner event writes have a bounded wait, not guaranteed cancellation: a timed-out fact transaction may commit after work completes. A proof must cover this late commit separately from a result already visible in the fact log. Studio's `recordAttemptStart` ignores a start for an ended item, but the artifact activity projection has its own reader and must be evaluated independently.

An informational fact arriving after archive remains in the fact log and may be projected into activity without changing the artifact. The activity reader advances and continues projecting other artifacts; only invalid events stop it.

## Race proof matrix

For each case, test both contenders winning under controlled transaction interleavings, not a probabilistic loop. Record which transaction owns each lock when the other begins, and assert final state, facts and work as well as the returned result.

1. Archive against flow start, input, comment, approval, retry, rename and restart request.
2. Archive against Orchestrator listener admission and restart admission.
3. Archive against Runner claim, finish, and result processing, including a completed item whose result fact has not yet been consumed.
4. Archive against a committed listener-triggering fact whose reader has not yet advanced.
5. Archive against a going execution or an in-flight merge effect, and a stopped execution whose queue items and facts are already processed.
6. Unarchive followed by each previously refused action.
7. Missing reader positions, a disconnected reader, a stale client and repeated actions; no condition may silently turn unknown work into idle.
8. A Runner event transaction commits after its local timeout and after an archive attempt; verify no action changes the archived artifact or loses admitted work.
9. Hold archive behind the Orchestrator's row-share lock, commit admission, and verify a fresh `READ COMMITTED` blocker snapshot refuses archive.
10. Hold the activity reader behind while other readers advance, and independently check the effect of pending and late activity on the archived artifact.

The tests must exercise actual component users and the shared PostgreSQL adapters, not superuser-only shortcuts. A broken-guard run must fail for the critical no-effects-after-archive invariant.

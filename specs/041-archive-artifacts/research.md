# Archive safety research

The advisory-lock and event-coordination proposals below are superseded by the 2026-12-13 decision recorded in [plan.md](plan.md): use the existing archive column and PostgreSQL row locks, without new coordination events.

## Existing state

- The V0 Studio schema forbids an archived artifact with a current flow run. This prevents archiving a flow that waits for a person; the approved behavior therefore needs a post-V0 migration.
- The Studio archive use case locks the artifact row, but checks only the flow run. The same lock is used by flow starts and decisions on a flow run; rename and restart also lock the artifact, but their use cases do not reject archived artifacts.
- The work queue records an artifact identifier and waiting, claimed, completed or given-up state. Studio and the Orchestrator enqueue in their own transactions. The Orchestrator separately records execution runs, including runs going and runs stopped for a person.
- A queue item can already be completed when Studio has not yet consumed its `run.attempt-ended` fact. That fact can record a version or enqueue another attempt; checking only waiting and claimed queue items would permit an effect after archiving.
- The Orchestrator consumes `flow-run.finished` and restart requests asynchronously and may start execution work from them. A committed fact can therefore still lead to work even when no queue item or execution run exists yet.
- A fact reader locks its `reader_positions` row before invoking its handler, then updates the position in the same transaction. Studio's reader is named `studio`; the Orchestrator's is named `orchestrator`. Taking a reader-position lock after the artifact lock would invert the reader's lock order and can deadlock.
- Orchestrator merge decisions and their external code-host actions do not share one transaction. The existing execution-run table records `going`, `stopped`, `finished`, and `cancelled`; the archive decision must not race with a run that can still perform an external action.
- Studio alone currently has privileges on `quatilo.artifacts`; the components database role cannot simply take that row lock without a deliberate grant or another shared coordination mechanism.
- Runner facts do not carry an artifact identifier: their envelope carries `flowRun` and `causedBy`, the work-item id. Pending Runner facts must be associated through the work item or flow run; filtering facts only on `facts.artifact` misses them. The Runner records an attempt end in the same transaction as its queue transition.
- Production enqueue callers are Studio's and the Orchestrator's `queue-work-requests` adapters. Both enqueue inside their respective decision transactions. A shared guard at admission must preserve the queue's established item-before-fact-write lock order.
- `apps/runner/src/adapters/postgres-run-events.ts` races a fact-writing transaction against a timeout. A timeout reports failure but does not cancel that transaction; a late fact can therefore commit after the Runner moves on. Do not assume that an empty queue plus consumed facts proves that no later Runner fact can arrive. The design must prevent late facts from changing archived artifacts without dropping work or losing the fact reader's position.
- The web archive panel clears its busy flag only when the returned promise resolves. A rejected promise leaves the action disabled.
- The route implementation and archive-specific contract accept `archived=false`, and the domain route test exercises it. The general Studio API contract instead says any value other than `true` is invalid (`specs/007-studio/contracts/api.md`): correct the contract without changing the existing behavior.

## Design work still needed

Find every producer of artifact effects, including asynchronous fact consumption, execution starts and the merge watcher. A guard based only on projected artifact activity is insufficient: the projection can lag and does not serialize with an archive. Specify a single lock order across the artifact, work queue and fact log, and validate deadlock and race behavior before implementation. Determine how pending facts and stopped execution runs interact with the approved rule; do not infer they are harmless from a queue state alone.

The migration must be tested both on an empty database and through `quatilo up` on V0 data, checking representative pre-existing data by hash. The approved Product or Architecture wording is: “An artifact may be archived while a flow run waits for a person, but not while work on it is admitted or running. Once archived, no action changes it until it is unarchived.”

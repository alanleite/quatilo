# Data model: Approved rollout before merge

The exact external representation and its field constraints are in [contracts/rollout.md](contracts/rollout.md).

## Selected flow step

The workspace opts a step in to rollout approval. Studio snapshots the flow on start and records the marker in the finished-step fact. An execution selects a flow and step; an absent selection preserves legacy behavior. The Orchestrator requires one finished, marked, human-approved version. Multiple candidates, a missing marker or mismatched selection refuse dispatch.

## Approved identity

Internal identity comprises artifact, flow run, flow, step, positive version, and the paths and SHA-256 identities of `spec.md` and `rollout.json`. Both paths occur exactly once in one version. Studio checks their verified bytes on approval; the Orchestrator verifies both before the first dispatch, freezes the identity in the execution run, and checks that same identity and approved contents at every later dispatch and merge. The public Studio API exposes no hash.

## Rollout definition

The constrained fields are `Rollout.version` (exactly 1), `Rollout.area` and `Rollout.service` (workspace safe names), `Rollout.environment` and `Rollout.flag` (nonempty strings), `Rollout.experiment` (a named fixed pair of distinct variants with positive integer allocations totalling 100 and the second as treatment), `Rollout.productMetric` (one metric), `Rollout.protectionMetrics` (one or more unique metrics), `Metric.name` (nonempty and unique across both metric groups), `Metric.minimumSample` (nonnegative integer), `Metric.anomalyRules` (unique nonempty rule names), `Protection.worseWhen` (`higher` or `lower`), `Protection.absoluteLimit` (finite and nonnegative), the schedule fields defined in the [rollout contract](contracts/rollout.md), `Rollout.decisionCriteria` (nonempty), and `Rollout.irreversibleEffects` (zero or more entries with nonempty description and responsible). Every object is strict. The contract defines the exact representation and relationships.

## Existence observation

One flag observation names flag and environment. Each metric observation names metric, service and environment. A successful observation matches the complete requested identity, says `present`, and is neither future nor older than 60 seconds at the merge decision. A batch belongs to the execution run revision, frozen approved identity, selected PR and its head, and active non-secret provider generation. `absent`, `unknown`, mismatched, unavailable, timed out, invalid or stale never authorizes a merge.

## Merge intent and pending

A checked merge intent is persisted before the host call and binds the batch to the exact repository, PR, head and unique attempt. An answer from another attempt cannot change it. A `merging` PR is reconciled by observing the host before retry; a successful answer or observed merged state can complete only the matching checked intent, including the observed PR number and head. A restart or plugin-generation change does not invalidate the already-recorded intent for reconciliation; it does invalidate any new merge attempt. A PR merged without matching prior evidence is recorded as an external effect, while the execution holds with a pending person request and safe, explicit reason. The request appears on the artifact and in Studio's needs-me filter for people with the relevant role. Pending holds the artifact, survives restart and requires no external notification. No further PR is merged while this external-merge request is pending, and no later check can retroactively approve the external merge.

`execution-rollout.wait-changed` records and clears rollout requests separately from the manual resolution of a partial or unknown merge. The execution remains held while the resource check is retried and resumes when a fresh check passes. An external-merge request stays pending without a timeout or automatic resumption.

## Admission intent

An immutable Orchestrator fact records the execution run ID as its unique admission key, the frozen approved identity and the exact merged repository, PR, head and commit identities. The run completion and fact are written in the same transaction. Duplicate completion or replay must not create a second intent.

The merge result and frozen identity remain on a finished execution run. A later controller consumes the admission intent idempotently. This slice starts no launch.

# Research: forms and continuation

## Rule omission and display

**Decision**: Resolve an omitted rule to one person with no roles; do not retain
the omission or change the API approval action or the web app.

**Rationale**: `apps/studio/src/domain/flow.ts` currently requires `rule` and
normalizes its roles. `view.ts` exposes the effective rule, which need not
distinguish omission from an explicit identical rule for this delivery.

**Alternatives**: A new label or an omission flag are deferred by Alan. Model
zero people — rejected by the maintainer and the constitutional person requirement.

## Submitted form values

**Decision**: Reuse version approval snapshots and expose the counted form
approvers separately by person in the following round's `finishedSteps`.

**Rationale**: `react` already snapshots the person's input and `round.ts`
already constructs finished-step approvals. Its current `finishedContent`
includes non-counting approvals as audit data; keep skill-driven behavior and
existing audit history intact while ensuring the skill-free next-round data
uses counted approvals, never an unsubmitted draft.

**Alternatives**: Merge answers or select the final approver — rejected because
these lose independent answers. Creating a synthetic AI version would violate
the no-round requirement.

## Local evidence

A read-only Bun script parsed the repository's five example workspace flows:
all nine steps declare `rule`. It also parsed the repository's Studio web
`quatilo-prod` test fixture: its four steps declare `rule`. This does not
inspect, establish anything about, or change any deployed workspace. The
current schema requires the rule (`flow.ts` lines 62–65), and the proposed
change must regression-test that explicitly declared rules retain their meaning.
The first script invocation failed because `js-yaml` has no default export;
the corrected named `load` import produced these counts.

# Research

## Title source and locking

Decision: Declare the title source on a flow as a step and field, and use its run's saved flow copy. Record the title on the existing artifact row with a human-override flag.

Rationale: `apps/studio/src/domain/flow.ts` validates and copies flow declarations; `apps/studio/src/app/context.ts` already serializes decisions using the artifact row. Both version recording and renaming can therefore share the lock and transaction. A live-only `studio.yaml` lookup would make a running flow depend on a later workspace edit.

Alternatives: derive on every read (does not persist the title or preserve a person's override); a separate title table (unneeded for one property).

## Runner pull-request activity

Decision: Correlate a Runner work item to an execution from the prior `execution-step.started` activity, if the artifact and work item identify exactly one execution. Preserve `runId` for compatibility.

Evidence: `apps/orchestrator/src/domain/decisions.ts` records `workItem` in `execution-step.started` before enqueueing it; `apps/studio/src/domain/artifact-events.ts` already projects it. `apps/studio/src/app/project-fact.ts` projects PR-ready facts using the artifact of the Runner fact's flow run.

Prototype: `bun -e` called `projectArtifactEvent` with an `execution-step.started` fact containing `executionRun: "execution"` and `workItem: "work"`; the resulting event contained both fields. This verifies their projection, not the end-to-end correlation.

Alternative: equating `runId` with `executionRun` is wrong: the former is a work item, not the execution.

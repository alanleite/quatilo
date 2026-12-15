# Research: Studio work and execution views

## Existing API and visual direction

- **Decision**: Reuse the Studio API port, current step actions, artifact event history and existing React components. Render the approved mockups' structure with the site's Geist and light/dark colors.
- **Rationale**: `apps/studio-web/src/ports.ts` already exposes artifacts, steps, reactions and artifact activity. `apps/studio-web/src/adapters/page/screens/Step.tsx` already renders fields, inputs, reactions and history. The approved mockups' `LEIA-ME.md` describes illustrative data and explicit missing API facts.
- **Alternative**: Add API endpoints or specialized backend events. Rejected by scope and unnecessary for information already exposed.

## Step attempts

- **Decision**: Derive a step's attempt ordinal from distinct start events in that execution; map end events by execution and run-wide `start`. Only assert an exact ordinal when preceding run-wide starts form a consistent prefix; otherwise mark the count unknown. Do not call the run-wide start ordinal an attempt anywhere in the UI.
- **Rationale**: `apps/orchestrator/src/domain/run.ts` defines `start` as the ordinal among all run step starts; `apps/orchestrator/src/domain/decisions.ts` assigns `run.starts.length + 1`. Studio projects that ordinal unchanged in `apps/studio/src/domain/artifact-events.ts`. End events can arrive late; they must not supersede a newer step start. Runner retries inside a work item are not represented by additional execution-step starts.
- **Alternative**: Use `start`, or return count plus one, as the step attempt. Rejected: both are run-wide or destination-specific rather than a count of that step's starts.

## Review wait

- **Decision**: Show an active review wait only while the relevant execution is active and its latest applicable wait event says waiting; ending the wait is not proof of approval. Report read errors and preserve uncertain relationships without guessing.
- **Rationale**: The projected `execution-review.wait-changed` contains only execution ID and waiting boolean, not reviewers or their decisions (`apps/studio/src/domain/artifact-events.ts`).
- **Alternative**: Infer GitHub approval from a cleared wait. Rejected because the API does not provide that fact.

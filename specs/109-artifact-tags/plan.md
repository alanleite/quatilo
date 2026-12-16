# Implementation Plan: Artifact tags and flow history in the artifact list

**Branch**: `109-artifact-tags` | **Spec**: [spec.md](spec.md)

## Summary

The artifact gets a sorted `tags` column. Studio applies a flow's tags when its run starts and a step's when it finishes, from the run's copy of the flow, writing `artifact.tags-changed` in the same transaction. The versioned list returns tags and finished flow runs and filters by both.

## Technical Context

Bun and TypeScript in `apps/studio`, `apps/studio-web` and `packages/contracts`; PostgreSQL 17. Follows `docs/architecture/code.md` and `docs/architecture/decisions.md`: decisions are pure functions over the artifact aggregate, infrastructure behind ports.

## Design

- `packages/contracts/src/domain/workspace/tags.ts`: the tag format (`tagPattern`, `tagMaxLength`, `tag`, `isTag`), shared by the fact contract and Studio. `studio-facts.ts`: `artifact.tags-changed` v1; `bun run contracts:export` writes its schema.
- `apps/studio/src/domain/flow.ts`: strict `tags` on the flow and `tags: { apply, remove }` on a step, with the repeated, empty and conflicting checks; parsed copies keep `tags` only when declared, so stored copies without them read the same.
- `apps/studio/src/domain/run.ts`: `Artifact.tags` and the change `set-artifact-tags`.
- `apps/studio/src/domain/tags.ts`: `nextTags` (apply, then remove, sorted) and `retag`, the decision part that changes the set and writes the fact only when it changes. `decisions.ts` runs it after `flow-run.started` in `startFlowRun` and after `step.finished` in `finishStep`.
- `facts.ts`, `artifact-events.ts` and `view.ts`: the fact, its activity projection and `tags` on the artifact view.
- List: `list.ts` adds `tags` and `finishedFlowRuns` to the summary; `list-query.ts` parses `tag` (normal form) and `finishedFlow` (safe name, 48 characters); `list-cursor.ts` binds them, optional so earlier cursors stay valid.
- Store: `apps/studio/sql/migrations/005-artifact-tags.sql` adds the column with a check of the format, a GIN index and a partial index on finished flow runs, registered as `005-studio-artifact-tags` in `scripts/schema-files.ts` and `scripts/db-prepare.ts`. The PostgreSQL adapter reads and writes `tags`, aggregates finished runs and filters with `tags @> array[...]` and `exists`; the fake does the same in memory.
- `apps/studio/openapi.yaml`: `Tag`, `Tags`, the new fields and parameters, and `tags` on `Flow` and `StepDeclaration`.
- `apps/studio-web`: optional `tags` and `finishedFlowRuns` in its API types, tags on the artifact header and list row, and a line for the activity event.
- `examples/workspace/flows/fix.yaml`: `tags: [hotfix]`.

## Tests

- Fast: `apps/studio/test/domain/tags.test.ts` (format, flow validation, `nextTags`, no-op `retag`, query parsing, cursor binding), `apps/studio/test/app/artifact-tags.test.ts` (start and step tags through the API, fact payloads and order, activity, list fields and filters, 400s, a refused flow), `apps/studio/test/example-workspace.test.ts` (`fix` tags `hotfix`), the StudioStore contract on the fake, the web app's list, page and activity tests, the contracts' schema list.
- Integration: the StudioStore contract on PostgreSQL; the migration list in `scripts/integration/db-prepare.test.ts` and `apps/cli/test/integration/app-up.test.ts`.

## Constitution Check

Pure decisions in the domain, effects behind ports, no classes; the contract is versioned and exported; docs updated in Product, Architecture and Status.

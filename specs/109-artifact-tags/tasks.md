# Tasks: Artifact tags and flow history in the artifact list

- [x] T001 The tag format and the `artifact.tags-changed` contract in `packages/contracts`, with its exported schema
- [x] T002 Flow and step `tags` in `apps/studio/src/domain/flow.ts`, refused whole when invalid
- [x] T003 `Artifact.tags`, `set-artifact-tags`, `nextTags` and `retag`, run at a flow run's start and a step's end
- [x] T004 The fact, its activity projection and `tags` on the artifact view
- [x] T005 The list's `tags` and `finishedFlowRuns`, the `tag` and `finishedFlow` filters and the cursor binding
- [x] T006 The migration `005-studio-artifact-tags`, the PostgreSQL adapter and the fake
- [x] T007 `apps/studio/openapi.yaml`
- [x] T008 The Studio web app shows tags and describes a tag change
- [x] T009 `examples/workspace/flows/fix.yaml` tags `hotfix`
- [x] T010 Fast tests and the StudioStore contract on the fake and PostgreSQL
- [x] T011 Product (Concepts, Workspace), Architecture (Studio, Artifacts, Build your own app), Build status, and the workspace contract of spec 007

## Follow-ups from review

- [ ] T012 [follow-up] needs decision: a database check that `quatilo.artifacts.tags` is sorted and without repeats, which the domain alone guarantees now, at apps/studio/sql/migrations/005-artifact-tags.sql:4, raised by claude-agent/sonnet (code review, round 1); hardening beyond the spec
- [ ] T013 [follow-up] needs decision: make `tags` and `finishedFlowRuns` required in the Studio web app's API types, which tolerate their absence, at apps/studio-web/src/domain/api.ts, raised by claude-agent/sonnet (code review, round 1); a client tolerance choice

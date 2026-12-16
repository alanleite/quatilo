# Tasks: Reopen a finished step, and readable pull requests

- [x] T001 The contracts in `packages/contracts`: `step.reopened`, `version.approval-lost`, `flow-run.finished`'s `title`, `pull-request.closed`, `code.pullRequest`, and their exported schemas
- [x] T002 The flow's `reopen` roles in `apps/studio/src/domain/flow.ts`
- [x] T003 The `superseded` state and `reopened` origin of a flow run, `newestRun`, and the refusals on a superseded run in `apps/studio/src/domain/run.ts` and `decisions.ts`
- [x] T004 `reopenOption`, `executionHold` and `reopenStep`, with the round's `reopened` input and the revision round in a reopened run
- [x] T005 The route `POST /flow-runs/{id}/steps/{step}/reopen`, `reopen` on the artifact and step reads, and `apps/studio/openapi.yaml`
- [x] T006 The migration `006-studio-reopen-step`, the PostgreSQL adapter, the fake and the StudioStore contract
- [x] T007 The activity projection of `step.reopened`, `version.approval-lost` and `pull-request.closed`
- [x] T008 The Orchestrator's approvals filter, the reaction to `step.reopened`, and the code host's comment, close and delete
- [x] T009 The pull request title, links and footer on every code dispatch, `pullRequest.titlePrefixes`, `QUATILO_STUDIO_WEB_URL`, from scratch after a reopened run, and the squash commit title
- [x] T010 The Runner's `pull-request.json`, description and update of an open pull request
- [x] T011 The Studio web app's Reopen action, refusal messages, superseded and reopened history and activity lines
- [x] T012 The example workspace: `reopen`, `tags: [feature]`, `pullRequest.titlePrefixes` and the skills
- [x] T013 Fast tests and focused PostgreSQL integration tests
- [x] T014 Product, Architecture, Build status and the contracts of specs 007, 015 and 016

## Follow-ups from review

- [ ] T015 [follow-up] needs decision: clean up every execution run's branch after a reopening, not only the latest run's `quatilo/<artifact>` branch, at apps/orchestrator/src/app/handle-fact.ts, raised by claude-agent/sonnet (code review, round 1); hardening beyond the spec, which names the artifact's one branch
- [ ] T016 [follow-up] needs decision: let the execution hold consider every started execution run, not only the last one, at apps/studio/src/domain/reopen.ts, raised by claude-agent/sonnet (code review, round 1); an artifact holds one execution run at a time, as archiving already assumes

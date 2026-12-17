# Tasks: Pull requests merged or closed outside Quatilo

- [x] T001 `outside` on `pull-request.merged` and the new `pull-request.closed-outside` in `packages/contracts`, with their exported schemas
- [x] T002 `domain/follow.ts`: the followed pull request, its state on the code host and the fact its end makes
- [x] T003 OrchestratorStore follow functions on PostgreSQL and the fake, with the contract
- [x] T004 CodeHost `readState` on GitHub, the fake and the stand-in, with the contract
- [x] T005 The migration `005-orchestrator-followed-pull-requests` with its backfill
- [x] T006 The fact reader follows and unfollows; a reopening and every decision unfollow in their transaction
- [x] T007 `follow-pull-requests.ts` in `serve`'s loop
- [x] T008 Studio's activity projection, and the web app's merge state and activity lines
- [x] T009 Fast tests, the focused PostgreSQL tests and the end-to-end scenarios
- [x] T010 Architecture (Orchestrator, Studio, Build your own app), Product (Concepts, Workspace), Build status, spec 016's contracts and `openapi.yaml`

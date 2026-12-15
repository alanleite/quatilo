# Implementation Plan: Studio web app parity with the Studio API

**Git Branch**: `070-studio-web-parity` | **Feature Directory**: `specs/070-studio-web-parity` | **Date**: 2026-12-14 | **Spec**: [spec.md](./spec.md)

## Summary

The Studio web app (`apps/studio-web`) gains the versioned artifact list and the collection stream in its one port, `StudioApi`, and moves Home, the artifacts list and the archived list onto them. The library history and version files become readable and downloadable. Studio does not change. [The audit](./research.md) lists every API operation against the app.

## Technical Context

TypeScript, Bun, React, as the app already uses; no new dependency. The app reaches Studio only through `/api/*`, which its server already passes on with the query and as a stream. The list contract is [spec 053's](../053-studio-list-queries/contracts/api.md); the version file operation is in [spec 007's](../007-studio/contracts/api.md).

CI-001 has a fast test on the fake where Home's open steps include one Studio does not list as needing the person; it must not show. Breaking it: derive "Waiting for you" from step reads alone; the test fails. CI-002 has a fast test where the collection stream sends ready, then changed, then closes and reopens; it counts reads after each, and a list with two pages turns its notice on instead. Breaking it: skip the read on `open` or `changed`; the test fails.

## Constitution Check

I: pass, nothing about a flow, step or field in code; filters take flow and step ids from `GET /flows`. II and III: pass, approvals and execution unchanged. IV: pass, fast tests for every decision and failure path, the contract suite on the fake and on Studio as a process. V and VI: not applicable. VII: pass, the app uses only the public API, as every client. VIII: pass, screenshots labeled as taken from a disposable run. IX: pass, no new component, port or dependency; one port gains three operations. Studio Web owns every behavior here. Recheck after design: same.

## Project Structure

- `src/domain/api.ts`: summary, page, list query and archive filter types.
- `src/domain/artifact-list.ts` (new): filters to query and back, the address search, the next page without repeats, the decision on a signal, rows of summaries, Home's waiting items and progress from summaries.
- `src/domain/route.ts`: the artifacts route carries filters; `#/archived` reads as Archived.
- `src/domain/library.ts` (new): the library history entry in words.
- `src/ports.ts`: `artifactList`, `listUpdates`, `downloadVersionFile`.
- `src/adapters/http-studio-api.ts`, `src/testing/studio-api.fake.ts`, `src/testing/studio-api.contract.ts`: the three operations; the fake applies the filters as the contract defines them, including needs me from its own steps.
- `src/adapters/page/follow.ts`: follows any updates stream, so one function follows an artifact or the collection.
- `src/adapters/page/list.ts` (new): the list's first page and Load more, and what Home reads, tested on the fake; `follow-hook.ts` gains `useFollowList`.
- `src/adapters/page/files.tsx` (new): a version's files as downloads.
- `src/adapters/page/screens/Home.tsx`, `Artifacts.tsx`, `Archived.tsx`, `Library.tsx`, `Step.tsx`, `Version.tsx`, `App.tsx`, `start.ts`.
- Tests: `test/domain/artifact-list.test.ts`, `test/domain/library.test.ts`, `test/domain/route.test.ts`, `test/integration/list.test.ts`, `page.test.tsx`, `cycle-page.test.tsx`, `follow.test.ts`, and the contract suite run by `studio-api.contract.test.ts` on the fake and on Studio.
- Docs: `docs/architecture/studio.md` only if it is wrong about the app; `docs/status/build.md`; `apps/studio-web/AGENTS.md`; `specs/008-studio-web/contracts/web.md` for the routes.

## Design

1. **Port.** `artifactList(token, query)` answers `{ artifacts, nextCursor }` from `GET /v1/artifacts` with only the parameters given. `listUpdates(token, signal)` opens `GET /v1/artifacts/updates` and yields `open` on `event: ready`, `changed` on `event: changed` and `alive` on a comment, the same events as an artifact's stream. `downloadVersionFile` answers the bytes as a Blob, as `downloadFile` does for the library.
2. **Following.** `followUpdates` takes the stream to open instead of an artifact id; the artifact screens pass `api.updates` for their artifact and the lists pass `api.listUpdates`. The live state and reconnection stay as they are: a read after every `open` and `changed`, a reconnect after silence or a close.
3. **Lists.** A list hook keeps the filters, the pages read and the cursor. A new filter starts from the first page. "Load more" appends the next page, dropping ids already shown. "Changed since" becomes one instant when a first page is read, kept for its "Load more". A refused continuation starts again from the first page once; a refused first page shows the refusal and keeps the rows. On a signal, a list with one page reads it again; a longer one keeps its rows and shows "The list changed" with Refresh.
4. **Home.** Home reads the active list with needs me, the active list, and the list of stopped executions, each up to five pages of 100. For each open step on the needs-me list it reads the step, as today, to word the item as questions, approval or revision with the rule's progress; a failed round becomes "Ask AI again" without a read. "Moving forward" and review waits come from the active summaries, and from the activity of those whose latest flow run finished, where executions run, and of those on "Waiting for you", for their path marks, as `homeProgress` decides today from full artifacts. Path marks still look up the full artifact from the cycle's shared list when present. Home follows the collection stream and, on each read, also reloads the cycle's shared answers.
5. **Artifacts list.** Filters above the list: Active, Archived or All; flow; step of that flow; Needs me; Changed since (any time, 24 hours, 7 days, 30 days). They live in the address, `#/artifacts?archive=archived&flow=f&step=s&needsMe=true&changed=7d`, so Back and a copied address keep them. Starting a flow on a new artifact stays at the top. Rows show the title, who created it and when, when it last changed, the latest flow and its step state, Open step when a flow is running, Unarchive when archived, and Details. `#/archived` opens the list with Archived chosen.
6. **Library history.** One pure function words an entry: "ana attached brief.pdf · Idea › Shape, version 2 · 2026-12-14 10:12 UTC", from the artifact's flow runs when it can name them, otherwise "in a flow run". Sizes read as B, KB or MB.
7. **Version files.** On the step page and the version page, each file name is a button that downloads it; a refusal shows its wording.

## Complexity Tracking

None: no new component, port or dependency.

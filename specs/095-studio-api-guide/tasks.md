# Tasks: Studio API guide

- [x] T001 Export Studio's route list and rewrite `route()` to match against it,
  moving the two `/v1` routes in; add each route's matching rules to
  `test/domain/api.test.ts`; compare old and new routers on a request corpus
  (every route, wrong methods, malformed UUIDs, versions and encodings,
  trailing slashes, overlaps) and record the result in `research.md`.
- [x] T002 Write `apps/studio/openapi.yaml` for every route, body, error code
  and stream.
- [x] T003 Add the schema checker and `test/openapi.test.ts` (routes both ways,
  error codes, no overlapping entries, checker failures); check statuses,
  answers, content types and accepted requests in the harness; plant a missing
  route, an extra route and a wrong response, and see each fail.
- [x] T004 Publish the file with the site build and confirm `docs:check`
  accepts the link; write "Build your own app"; link it from the sidebar and
  `studio.md`; add the Decisions entry; update Build status with what the
  document holds and its gaps, and `apps/studio/AGENTS.md`.
- [x] T005 Copy `apps/studio-web` outside the repository and build and validate
  it alone; run `bun run check:fast` and `bun run check`; capture and review
  the changed pages; then the code review round.

## Follow-ups

- [ ] T006 [follow-up] needs decision: serve every Studio route under `/v1`, keeping the unversioned paths during a deprecation window, at `apps/studio/src/domain/api.ts` (`routes`), raised by the coordinating session's briefing; an API change, out of scope here.
- [ ] T007 [follow-up] needs decision: CORS in Studio with an explicit list of allowed origins, at `apps/studio/src/main.ts`, raised by the coordinating session's briefing; a design change, out of scope here. Today a browser app uses a same-origin proxy.
- [ ] T008 [follow-up] needs decision: generate the OpenAPI request bodies from Studio's zod schemas, or the whole document from code, at `apps/studio/openapi.yaml`; out of scope here, the document is written by hand and checked by tests.

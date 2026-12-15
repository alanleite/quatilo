# Implementation Plan: Studio API guide

## Technical Context

Studio (`apps/studio`) owns the routes and the document; the Studio web app
(`apps/studio-web`) is read, not changed, as the reference client the guide
cites. The docs site (VitePress) publishes the guide and the file. Bun, zod,
js-yaml and VitePress are already dependencies; nothing is added.

## Constitution Check

API-first (VII): the document makes Studio's contract usable by any client.
OpenAPI 3.1 as the contract format is the maintainer's decision of 2026-12-15;
this pull request records it in `docs/architecture/decisions.md`, as the
constitution allows. Deterministic validation (IV): route drift and shape
drift fail synthetic tests, each shown to fail on a planted defect. Evidence
(VIII): each guide statement is to be read in code, or marked unverified.
Simplicity (IX): one route list, one YAML file, a small schema checker in
Studio's tests; no generator, no new dependency. Docs stay in their subjects:
the guide is Architecture, progress is in Build status.

## Design

- `apps/studio/src/domain/api.ts` exports `routes`, each `{ method, path }` with
  `{name}` path parameters. `route()` decodes the path as today and takes the
  first entry whose method, length and literal segments match and whose
  parameters pass their rule (UUID for `artifact`, `file`, `executionRun`,
  `launch` and `flowRun`; nonempty for `step` and `field`;
  `^[1-9][0-9]{0,8}$` for `number`; `{path}`, last, takes the rest of the path,
  one segment or more, joined by `/`), then builds the operation as today. A
  test proves no two entries can match the same request, so order never
  decides. The two `/v1` routes move from `handle-request.ts` into the list as
  operations that handler opens; they are matched on the undecoded path, as
  now. Body, query and `after` checks keep their order. `statusOf` is exported
  for the error-code test.
- `apps/studio/openapi.yaml`: OpenAPI 3.1, `bearerAuth` security on all but
  `POST /sessions`; components for each body Studio answers, written from
  `src/domain/view.ts`, `src/app/operations.ts`, `src/app/library.ts`,
  `src/domain/list.ts`, `src/domain/restart.ts`, `src/domain/launch.ts` and
  `src/domain/flow.ts`; open maps (props, values, events' extra fields) stay
  open. Server-sent event routes answer `text/event-stream`, files bytes.
- `apps/studio/test/openapi.ts` (helper) loads the document and checks a value
  against a schema: `$ref`, `type` with null, `properties`, `required`,
  `additionalProperties`, `items`, `enum`, `const`, `oneOf`, `anyOf`, `minimum`.
  An object schema with `properties` and no `additionalProperties` refuses
  unknown keys in the check only, so the document stays open for clients.
  `test/openapi.test.ts`: the route list against the document both ways, error
  codes against `statusOf`, the checker's own failures, and no overlapping
  entries. `test/domain/api.test.ts` gains each route's matching rules.
  `test/app/harness.ts` checks in `call` every status against the route's
  documented responses, every JSON answer against its schema, streams and files
  by content type, and every accepted JSON request against its request body.
- Docs: `docs/architecture/build-your-own-app.md`; the sidebar; a link in
  `studio.md`'s API section; a Decisions entry for the contract format;
  VitePress `buildEnd` copies the YAML to `studio-openapi.yaml` in the site
  output, and the guide links it. Build status says what the document holds
  and the gaps (`/v1`, CORS, the web app's token in `localStorage`).
  `apps/studio/AGENTS.md` names the document as the API's contract in place of
  spec 007's Markdown contract, which stays untouched as history.

## Validation

`bun run check:fast`, `bun run check` (with `docs:check`, which must accept the
download link); a one-time corpus comparison of the old and new routers
(scratch script, result in `research.md`); planted-failure runs for the route
and shape checks; a copy of `apps/studio-web` outside the repository built and
validated on its own; screenshots of the changed pages in the disposable
browsers. No integration file changes, so no focused integration run is
needed; Studio's HTTP server code is unchanged.

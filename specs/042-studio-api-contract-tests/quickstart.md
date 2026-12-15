# Quickstart

Run `bun run test:integration apps/studio-web/test/integration/studio-api.contract.test.ts`
and the new integration tests, then `bun run check` and
`bun run test:integration`. Docker is required; no provider credentials are used.
Temporarily rename a field under test on one side, run the affected test, record
its failure and restore the source before committing.

The integration runner provisions its own disposable database; it never uses
a supplied database.

## Coverage baseline

The existing `studio-api.contract.test.ts` invokes the named contract cases;
the additional `http-contract.test.ts` checks gaps in their response shapes.
Assertions allow extra properties.

| Route | Essential values and state |
| --- | --- |
| POST /sessions | token, username, expiry; invalid password |
| GET /catalog | components, value and props |
| GET /flows | flow id, name, version, requirements, steps, fields and rules |
| POST /flow-runs | artifact and flowRun identifiers; new and existing artifact |
| GET /artifacts | id, creator, timestamp, title, flows, flow runs and steps; archived filter |
| GET /artifacts/:id | list fields, startable options and execution runs |
| POST /artifacts/:id/archive and /unarchive | empty success and changed archived state |
| PUT /artifacts/:id/title | empty success and title read back |
| GET /artifacts/:id/events | events, position and event fields |
| GET /artifacts/:id/events/stream | incremental event fields and resume |
| GET /artifacts/:id/updates | open and changed signals |
| GET /flow-runs/:run/steps/:step | identity, current version, fields, actions, rule and history |
| PUT /flow-runs/:run/steps/:step/inputs/:field | empty success and input read back |
| POST /flow-runs/:run/steps/:step/comments | id and comment read back |
| POST /flow-runs/:run/steps/:step/reactions | resulting state and reaction read back |
| POST /flow-runs/:run/steps/:step/retry | successful writing state after failed round |
| POST /artifacts/:id/execution-runs/:run/restart | accepted response and recorded null note |

The suite also checks 401, 404, 409 and 400 validation refusals. Both streams
are bounded and cancelled after the expected events.

## Route to test

The following names are tests in `src/testing/studio-api.contract.ts`, invoked
against the real server by `test/integration/studio-api.contract.test.ts`, except
where marked `http-contract` for `test/integration/http-contract.test.ts`.

| Route | Test |
| --- | --- |
| POST /sessions | signing in gives a token for the username |
| GET /catalog; GET /flows | the flows and the catalog are the workspace's; real catalog, flow, artifact and step responses expose client fields (http-contract) |
| POST /flow-runs; GET /artifacts; GET /artifacts/:id | starting a flow makes an artifact whose first step is open; real catalog, flow, artifact and step responses expose client fields (http-contract) |
| POST /artifacts/:id/archive; POST /artifacts/:id/unarchive | an archived artifact leaves the default list for the archived one, and comes back |
| PUT /artifacts/:id/title | a person renames an artifact, a repeated title changes nothing, and refusals name their cause |
| GET /artifacts/:id/events; GET /artifacts/:id/events/stream | artifact history and resumed event stream share the same ordered facts |
| GET /artifacts/:id/updates | the updates stream opens, then says the artifact changed after a write |
| GET /flow-runs/:run/steps/:step | a step names its declared fields and skills; real catalog, flow, artifact and step responses expose client fields (http-contract) |
| PUT /flow-runs/:run/steps/:step/inputs/:field | a saved input is read back only by its author |
| POST /flow-runs/:run/steps/:step/comments | a comment is listed with its author |
| POST /flow-runs/:run/steps/:step/reactions | sending answers starts a revision |
| POST /flow-runs/:run/steps/:step/retry | retry sends the real server a failed round and returns its writing state (http-contract) |
| POST /artifacts/:id/execution-runs/:run/restart | restart sends a null note and Studio records the request (http-contract) |

## Mutation proof

On 2026-12-12 `ordinal` was temporarily renamed to `renamedOrdinal` in
`apps/studio/src/domain/view.ts`. Running
`bun run test:integration apps/studio-web/test/integration/http-contract.test.ts`
failed the response-shape test: expected `ordinal: 1`, received
`renamedOrdinal: 1` (2 passed, 1 failed). The source was restored; the
unmodified test previously passed all three cases.

## Verification

- `bun run check`: 15.9 seconds of the 480-second budget, 2,635 synthetic
  tests passed; it includes `docs:check`. Three pre-existing lint warnings.
- `bun run test:integration`: 571 tests passed in 184.9 seconds; synthetic
  model responses only.
- Build status screenshot reviewed from the static built page with its styles
  embedded, using the disposable browser pool.

Before merge, the maintainer runs `bun run check` again, pastes its summary
into the PR and obtains Alan's approval. This PR does not merge itself.

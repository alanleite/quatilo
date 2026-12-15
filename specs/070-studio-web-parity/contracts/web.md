# Contract: the web app's lists and files

Extends [spec 008's web contract](../../008-studio-web/contracts/web.md).

## Routes

- `#/artifacts` with an optional query: `archive=active|archived|all` (default `active`), `flow=<id>`, `step=<id>` (kept only with `flow`), `needsMe=true`, `stopped=true` (sent as `executionStopped=true`), `changed=24h|7d|30d`. Unknown or malformed values read as their default. The app writes only non-default values, in that order.
- `#/archived` reads as `#/artifacts?archive=archived`.

## Port

- `artifactList(token, query)`: `GET /v1/artifacts` with the given parameters only; answers `{ artifacts: ArtifactSummary[], nextCursor: string | null }` or the refusal.
- `listUpdates(token, signal)`: `GET /v1/artifacts/updates`; yields `open` for `event: ready`, `changed` for `event: changed`, `alive` for a comment line; a refusal when it could not open, `unreachable` when it broke.
- `downloadVersionFile(token, flowRun, step, version, path)`: `GET /flow-runs/{id}/steps/{step}/versions/{n}/files/{path}`, each path segment encoded; answers the bytes as a Blob or the refusal.

## Behavior

- A list reads after the collection stream is ready, again on each `changed`, and after reconnecting. With one page shown it reads again by itself; with more it keeps its rows and offers Refresh.
- Home reads the active list with `needsMe=true` and the active list, each up to five pages of `limit=100`, and says when more remain.
- Changed since sends `updatedSince` as the UTC instant the window starts, from the person's clock when a first page is read; every "Load more" of that read sends the same instant.
- A refused continuation starts again from the first page once; a refused first page shows the refusal and keeps the rows shown.
- Home reads activity only for active artifacts whose latest flow run finished and for those on "Waiting for you".

# Contract change: the Studio API

Changes to [spec 007's API contract](../../007-studio/contracts/api.md), which is updated in place.

## Errors

A new 409 code, `artifact-archived`: the artifact is archived, on archiving it again or starting a flow run on it.

A new 409 code, `artifact-not-archived`: the artifact is not archived, on unarchiving it.

Archiving is refused with 409 `artifact-busy` while work or processing remains; see [spec 041](../../041-archive-artifacts/contracts/api.md).

## `POST /artifacts/{id}/archive` and `POST /artifacts/{id}/unarchive`

No body, or `{}`; any other body answers `invalid-request`. Answers 204. An unknown artifact answers 404 `not-found`.

## `GET /artifacts` and `GET /artifacts/{id}`

Each `Artifact` also answers:

```json
{ "archived": true, "archivedAt": "2026-12-10T12:30:00.000Z", "archivedBy": "bea" }
```

`archivedAt` and `archivedBy` are null when `archived` is false.

`GET /artifacts` lists the artifacts that are not archived; `GET /artifacts?archived=true` lists only the archived ones. `archived=false` is the default; any other value, or the parameter repeated, answers `invalid-request`.

## `POST /flow-runs`

On an archived artifact, refused with `artifact-archived` before any other check.

## Activity

`GET /artifacts/{id}/events` includes `artifact.archived` and `artifact.unarchived`, each naming the person.

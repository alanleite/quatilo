# Research: the Studio API against the Studio web app

Audit of `main` at `b7105f1`: every route `apps/studio/src/domain/api.ts` and `apps/studio/src/app/handle-request.ts` answer, against the calls of `apps/studio-web/src/ports.ts` and the screens that make them.

| API operation | Web app before this feature | Gap | Closed by |
| ------------- | --------------------------- | --- | --------- |
| `POST /sessions`, `DELETE /sessions` | Sign in, Sign out | None | |
| `GET /catalog` | How it works | None | |
| `GET /flows` | Every screen; refused flows on Artifacts and How it works | None | |
| `POST /flow-runs` | Start on a new artifact (Artifacts, Home) and on one artifact | None | |
| `GET /artifacts?archived=` | Home, boards, Artifacts, Archived | Unbounded; Home reads every open step and opens one stream per artifact | This feature, for Home, Artifacts and Archived |
| `GET /v1/artifacts` with `archive`, `flow`, `step`, `needsMe`, `executionStopped`, `updatedSince`, `limit`, `cursor` | Not used | No filter or paging in the app | This feature |
| `GET /v1/artifacts/updates` | Not used | Home follows N artifact streams | This feature |
| `GET /artifacts/{id}` | Artifact, Step, execution page | None | |
| `GET /artifacts/{id}/files`, `POST …/files`, `GET …/files/{file}`, `PUT …/consideration` | Library panel on the artifact page | History shows flow run ids, a step index and ISO times; sizes in bytes | This feature |
| `POST /artifacts/{id}/archive`, `…/unarchive` | Artifact page; Unarchive on Archived | None, besides the list | This feature moves Archived onto the list |
| `PUT /artifacts/{id}/title` | Rename on the artifact header | None | |
| `POST /artifacts/{id}/execution-runs/{run}/restart` | Run again on the execution page, continue shown as not available | None | |
| `GET /flow-runs/{id}/steps/{step}` | Step page, Home, titles | None | |
| `GET …/versions/{n}` | Version page reads the step's history instead | None: same content | |
| `GET …/versions/{n}/files/{path}` | Not used: file names shown as text | No download | This feature, downloads; spec 062 shows HTML mockups and spec 064 reads files as text |
| `PUT …/inputs/{field}`, `POST …/comments`, `POST …/reactions`, `POST …/retry` | Step page | None; anchors are spec 062 | |
| `GET /artifacts/{id}/updates` | Artifact, Step and Library follow it | None | |
| `GET /artifacts/{id}/events`, `…/events/stream` | Execution page, artifact timeline, Home | None | |

Work in progress elsewhere, not repeated here: comment anchors and the HTML mockup viewer (062), the execution stopped for a person and Resolved (061), the launch on an artifact (064), AI rounds reading the library (065, which changes the library's wording on AI).

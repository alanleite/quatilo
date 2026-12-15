# API contract

- `GET /artifacts` and `GET /artifacts/{id}` include `title: string | null` on each artifact.
- `PUT /artifacts/{id}/title` accepts `{ "title": "..." }`, requires the normal bearer token and returns 204 on success, including a no-op repeat. An invalid body returns 400, an invalid or missing token returns 401, and a missing artifact returns 404.
- Artifact activity includes `artifact.title-changed`, with `title`, `person`, `time` and artifact envelope.
- `run.pull-request-ready` retains `runId` and includes `executionRun` only when the existing execution activity links that work item unambiguously.
- `POST /flow-runs` returns artifact and flow-run identifiers, not an artifact representation; the updates stream is a refresh signal with no artifact body.

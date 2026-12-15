# Research

- The Runner waits for stable agents, then creates a session; it does not connect integrations.
- `specs/004-runner/poc-report.md` records `claude-agent` connection using
  `POST /api/integration/claude-agent/connect/external` and `claude-login`.
- A prior local probe on the maintainer's machine, outside the repository
  uses `GET /api/model` to wait for discovery; the response is not proof of a valid credential.
- A prior local probe uses one successful connection before polling the catalog.
  Whether reconnecting restarts discovery is unverified, so avoid reconnecting
  after success.

# GitHub authentication

- Generates process-local GitHub App installation tokens for the Runner and Orchestrator; it never distributes credentials between components.
- Follow `docs/architecture/code.md`: pure domain decisions, effects behind ports, with a fake and one contract suite per port.
- Never emit private keys, JWTs or installation tokens in errors, logs, persisted state or agent sessions.

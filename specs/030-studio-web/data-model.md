# Data model: Studio work and execution views

- **Artifact**: existing ID, title when available, flow runs and ordered activity history; no persistent client-side copy of facts.
- **Actionable step**: artifact and flow-run IDs, step ID, current version, its fields and allowed actions; a refused read is unknown, not empty.
- **Execution**: execution ID with ordered start/end/return/review/PR facts. A start ordinal is unique within the run, not within a step. Exact per-step attempt ordinals require an unbroken consistent start prefix from 1; incomplete or conflicting activity remains explicitly unknown.
- **Pull request**: show service, repository, number, safe HTTP(S) URL and merge commit when recorded. A review wait does not identify the reviewer or certify approval.
- **Theme**: light or dark presentation preference, not an artifact or workspace fact.

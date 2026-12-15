# Research: simulated launch

## Base and capability contracts

PR #85 defines a single capability host with versioned requests, observations and safe hold/refusal results. Its contract at `specs/045-orchestrator-plugins-base/contracts/capabilities.md` names deployment, flags, experiments, metrics and alerts, including operation identifiers for reconciliation. The five capability branches are still being developed: this plan does not claim their final interfaces are available or stable. Reconcile their actual contracts once the lead signals they are ready.

## Events and decisions

The existing fact log orders immutable facts and advances a reader position transactionally; `docs/architecture/communication.md` describes the contract. The existing execution domain returns state, facts and effects as data. Reuse that pattern: write an action-intended fact and pending operation before calling a provider, and then write the result or uncertainty. A restart that finds an unresolved action observes the same operation; it never blindly sends it again. Duplicate inputs are ignored by stable identities and the existing transactional locking discipline.

Alternatives rejected: replaying by calling providers would repeat real effects; storing only a final status cannot explain the decisions or recover a lost response.

Fact-id uniqueness alone does not prevent duplicate logical operations: use a serialized run and stable logical-action key. An uncertain transaction commit is reconciled from durable state before acting; a duplicate fact insertion is not assumed to be a successful append. No exactly-once guarantee spans the database and an external provider.

`packages/fact-log/AGENTS.md` requires reading facts through `createReader`.
Do not add a direct query to its table for launch replay. The Orchestrator
projects its own launch facts in the transaction that writes them; the
projection preserves order and survives a restart. Other fact-log reads use
the reader.

## Person request versus delivery

The lead decided that a person request is a distinct fact from alert delivery. An unconfirmed delivery remains unknown. A failure to alert does not block independent flag disable and rollback; it is recorded and a person is requested.

## Experiment and rollout

The lead decided that the examples configure and observe an experiment, while policies without an experiment remain valid. The company supplies stages, thresholds and windows; the simulation's numbers are fixtures, not a required process.

## Integration of independent PRs

Use a separate integration branch from PR #85 with the five capability heads merged; make it the launch PR's base and merge it into the feature branch. This preserves individual PR reviewability and avoids pretending that unmerged dependencies are already on main. Record exact heads and links after the lead signals Phase B.

The integration branch `integration-052-orchestrator-launch` includes
PR #85 at `96b49e4`,
PR #87 at `7d574a7e`,
PR #86 at `6dfe78b9`, and
PR #88 at `039032e8`, and
PR #89 at `a624fb95`, and
PR #90 at `a298d59`,
including content-bound alert operation IDs. Verify all final heads before opening the
launch PR.

## Simulation persistence

The command writes facts to a dedicated disposable PostgreSQL instance and reads them back for replay; an in-memory trace alone would not prove persisted facts or restart recovery. Synthetic domain tests remain independent of Docker and PostgreSQL. The command never uses the shared development or production database.

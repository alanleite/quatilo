# Research: Alerts providers

## Foundation boundary

Decision: reuse the version 1 foundation envelope, host and conformance kit, adding an alerts-specific behavioral suite. Rationale: the current kit checks response schemas and identity but not duplicate sends or reconciliation. Alternative: separate suites per provider, rejected because they can diverge. Evidence: inspected `packages/contracts/src/domain/capabilities.ts` and `packages/contracts/src/testing/index.ts` in the unfinished base worktree on 2026-12-12; recheck after rebase.

## Unknown sends

Decision: reconcile the alert and operation before any retry. Rationale: lost replies do not mean a send failed. Alternative: automatic retry or assume delivered, rejected because either may duplicate an irreversible effect or claim a false success. This applies to simulations only; real delivery remains outside scope.

## Controlled time and state

Decision: use controllable time and simulate persistent disk state. Alternative: ambient clock or ephemeral disk-only state, rejected because observations or restart results would not be reproducible. Exact process composition is subject to the final foundation protocol.

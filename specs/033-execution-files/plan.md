# Plan: Execution files

## Technical Context

TypeScript and Bun; the Orchestrator owns the change. Preserve each completed result's path, hash and size on its step start in the existing execution run document. On dispatch add one `execution` input version containing `<step>/<start>/<path>` entries; omit it when empty. The name cannot equal `<flow>-<step>`. Keep approved versions and their checks unchanged. Read old documents with a default empty file list.

## Constitution Check

Pass: the platform remains generic; only approved work runs; files are scoped to the execution; no new dependency, port or component is needed. A missing content hash still fails in the Runner. Tests exercise stale results and failure paths. No product metrics are required.

## Project Structure

- `apps/orchestrator/src/domain`: immutable file references and dispatch mapping.
- `apps/orchestrator/src/app`: take files only from completed successful results in the fact transaction.
- `apps/orchestrator/src/adapters`: extend the existing PostgreSQL run document schema; existing OrchestratorStore adapter, fake and contract suite remain.
- `apps/orchestrator/test`: fast tests with existing fakes.
- Update the session contract, approved architecture, product and Build status.

## Verification

Fast tests cover forward, send-back, same paths, no output, failed and stale attempts and new-run isolation. Prove CI-001 by temporarily breaking isolation and observing a test fail, then restore. Run the full check, review changed site pages and run one requested code review before the PR.

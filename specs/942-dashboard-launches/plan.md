# Implementation Plan: Dashboard executions and launches

**Branch**: `942-dashboard-launches` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

Based on `main` after #149.

## Summary

`DevDatabase` gains `executions()` and `launches()`. A pure module, `domain/launches.ts`, holds the rows, masking, `executionView`, `executionCounts`, `executionMatches`, `launchesView` and `orderedLaunches`. `app/read-launches.ts` masks the reads; `/api/executions` and `/api/launches` serve them; `page/executions-view.ts` and `page/launches-view.ts` draw the tabs.

## Constitution Check

- Pure domain, infrastructure behind ports: decisions are pure; the port gains two functions with the fake and the contract. Pass.
- Failure paths tested: a missing table, an unreachable database, masking. Pass.
- Docs current: How we work (dashboard) and `apps/dashboard/AGENTS.md`. Pass.

## Design

- Executions: one SELECT on `execution_runs`; one on `facts` for the types in `executionFactTypes` whose `payload->>'executionRun'` names a listed run; titles from `artifacts`, best effort.
- Launches: `managed_launches` left joined to `execution_runs` for `document->'rollout'`; `launch_facts` events for the listed launches; `launch.decision-requested` facts; titles best effort.
- Stamp: one more part, md5 of executions' id, state and revision, of launches' id, stage and due time, and the newest launch fact sequence.

## Project Structure

```text
specs/942-dashboard-launches/   spec.md, plan.md, tasks.md
apps/dashboard/src/domain/{launches.ts,rows.ts}
apps/dashboard/src/app/read-launches.ts
apps/dashboard/src/{ports.ts,main.ts}
apps/dashboard/src/adapters/postgres-dev-database.ts
apps/dashboard/src/adapters/page/{client.ts,page.html,executions-view.ts,launches-view.ts,artifacts-view.ts}
apps/dashboard/src/testing/{seed.ts,dev-database.fake.ts,dev-database.contract.ts}
apps/dashboard/test/{app/read-launches.test.ts,domain/launches.test.ts,integration/setup.ts}
apps/dashboard/AGENTS.md, docs/contributing/how-we-work.md, specs/941-dashboard-artifacts/tasks.md
```

## Complexity Tracking

None.

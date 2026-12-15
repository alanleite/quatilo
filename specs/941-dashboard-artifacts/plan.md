# Implementation Plan: Dashboard artifacts, library and mockups

**Branch**: `941-dashboard-artifacts` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

Stacked on #138 (`940-dashboard-navigation`).

## Summary

`DevDatabase` gains `artifacts()` and `artifact(id)` over Studio's tables, read as one short SELECT per table. A pure module, `domain/artifacts.ts`, holds the rows, the id check, masking, `libraryView`, `flowRunsView`, `mockupsOf` and the list filter. `app/read-artifacts.ts` masks the reads; `/api/artifacts` and `/api/artifact` serve them; `page/artifacts-view.ts` draws the tab.

## Constitution Check

- Pure domain, infrastructure behind ports: decisions are pure; the port gains two functions with the fake and the contract suite. Pass.
- Failure paths tested: malformed and unknown ids, missing tables, an unreachable database. Pass.
- Docs current: How we work (dashboard) and `apps/dashboard/AGENTS.md`. Pass.

## Design

- `TableNames` gains Studio's ten tables, so a test can point one at a missing table.
- The stamp gains one part: artifacts' count and revisions, the newest library action, considered files, comments, reactions and step states.
- The integration setup applies `scripts/db-prepare.ts`'s migrations to `dashboard_test` as well as the V0 files, replacing the schema name only where it is followed by a dot, a space, `;` or the end.
- A mockup preview reads the file through `/api/content` (masked text, at most 512 KiB) and sets it as the `srcdoc` of an `<iframe sandbox>` with a Content-Security-Policy that allows inline styles and data images only.

## Project Structure

```text
specs/941-dashboard-artifacts/   spec.md, plan.md, tasks.md
apps/dashboard/src/domain/{artifacts.ts,rows.ts}
apps/dashboard/src/app/read-artifacts.ts
apps/dashboard/src/{ports.ts,main.ts}
apps/dashboard/src/adapters/postgres-dev-database.ts
apps/dashboard/src/adapters/page/{client.ts,page.html,artifacts-view.ts}
apps/dashboard/src/testing/{seed.ts,dev-database.fake.ts,dev-database.contract.ts}
apps/dashboard/test/{app/read-artifacts.test.ts,domain/artifacts.test.ts,integration/setup.ts}
apps/dashboard/AGENTS.md, docs/contributing/how-we-work.md
```

## Complexity Tracking

None.

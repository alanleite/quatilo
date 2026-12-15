# Implementation Plan: Dashboard installation view

**Branch**: `943-dashboard-installation` | **Date**: 2026-12-15 | **Spec**: [spec.md](./spec.md)

Shipped with 942 in one pull request, on branch `942-dashboard-launches`.

## Summary

A second port, `InstallationFolder`, with `adapters/installation-folder.ts` (files and loopback health), a fake and a contract suite. A pure module, `domain/installation.ts`, parses what the adapter gathers (`FolderFiles`) into `InstallationInfo`, decides health targets, plugin problems and the upgrade history, and masks. `main.ts` builds the adapter when `DASHBOARD_DATA` is set and serves `/api/installation`; `page/installation-view.ts` draws the tab, reading migrations through `/api/table?name=schema_history`.

## Constitution Check

- Pure domain, infrastructure behind ports: one new port with fake, contract and both contract tests. Pass.
- Failure paths tested: missing installation, failing health, non-loopback addresses, a stuck journal, masking. Pass.
- Docs current: How we work (dashboard) and `apps/dashboard/AGENTS.md`. Pass.

## Project Structure

```text
specs/943-dashboard-installation/   spec.md, plan.md, tasks.md
apps/dashboard/src/domain/installation.ts
apps/dashboard/src/adapters/installation-folder.ts
apps/dashboard/src/app/read-installation.ts
apps/dashboard/src/{ports.ts,main.ts}
apps/dashboard/src/adapters/page/{client.ts,page.html,installation-view.ts}
apps/dashboard/src/testing/{installation-folder.fake.ts,installation-folder.contract.ts}
apps/dashboard/test/{installation-folder.contract.test.ts,integration/installation-folder.contract.test.ts,domain/installation.test.ts,app/read-installation.test.ts}
apps/dashboard/AGENTS.md, docs/contributing/how-we-work.md
```

## Complexity Tracking

None.

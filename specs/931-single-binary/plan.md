# Implementation Plan: One Quatilo binary

**Branch**: `931-single-binary` | **Date**: 2026-12-15 | **Spec**: [spec.md](spec.md)

## Summary

Build one Bun executable from a packaging entry point in `scripts/`. Preserve
the existing manifest, paths and release assets. Six small shell launchers pass
old command lines to the sibling binary; fresh service definitions invoke the
binary directly. Thus existing CLI and manager configurations can cross the
format boundary without rewriting their service definitions or database.

## Technical context

TypeScript and pinned Bun 1.4.5, existing launchd and systemd supervisors,
PostgreSQL in Docker and both existing archive platforms. No dependency added.
The entry point routes public `serve` and `db prepare`, and the legacy launchers
reach the same component entry functions with their original arguments. Each
source entry point keeps its own direct invocation, startup and exit behavior.
Build the dashboard and Studio web assets before compiling and embed both.

## Constitution check

- I–III and V–VI: the component boundaries and the flow, approval, launch and
  Runner isolation behavior remain intact.
- IV and VIII: native install and upgrade tests cover bindings, sign-in and
  failure paths; the release gate runs a published predecessor.
- VII: one binary still launches isolated component processes; the Studio web
  app continues to use the Studio API. The dashboard stays read-only and local.
- IX: the launchers avoid a second installation layout, a service rewrite or a
  two-release bridge. No change to schema grants; use the components account
  and retain the dashboard's `default_transaction_read_only` connection setting.
- The packaging entry point belongs to repository tooling, where relative imports
  of app composition points do not create dependencies between apps.

## Project structure

- `scripts/release-build.ts` and the new bundle entry own compilation, assets and
  compatibility launchers. `scripts/db-prepare.ts` and the five app composition
  points export their command entry functions.
- `apps/cli/src/domain/command.ts` owns the fresh install dashboard port and
  `installation-settings.ts` accepts the dashboard in the managed service set.
  `apps/cli/src/main.ts` composes the dashboard using state and port checking
  and passes the installation's data path as `DASHBOARD_DATA`.
  It derives `DATABASE_URL` from the existing components credential in private
  `state.json`, using the same private environment files as the other services.
  `serve dashboard` ignores inherited `DASHBOARD_HOST` and checks the HTTP host
  against the loopback address. It relies on local user isolation on the host.
  `register-services.ts` writes direct commands and `service-definitions.ts`
  verifies both layouts. The dashboard gets no workspace argument and does not
  run a workspace validator.
- Existing `Files`, `Processes`, `Installation` and supervisor interfaces,
  adapters, fakes and contract suites continue to drive upgrade. No new adapter
  port is required.
- Extend the build regression test, CLI parser and service-definition tests,
  installed release integration and `release-upgrade-proof.ts`. Keep the release
  workflow's predecessor selection and publication unchanged.

## Data model

`release.json`, manifest file paths, installation settings version, upgrade
journal, and database history remain compatible. The dashboard entry is present
only in fresh installation settings; its loopback URL participates in health
checks. Older settings without a dashboard remain valid. The legacy CLI does not
understand the dashboard entry in fresh installations.

## Complexity tracking

The shell launchers are a compatibility surface at installed paths. They have no
version detection, environment override, or background process. They remain needed
for upgrades and existing service definitions that reference those paths.

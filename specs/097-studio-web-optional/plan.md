# Implementation Plan: Studio web app on by default, can be turned off

## Technical Context

Only `apps/cli` changes: Bun, TypeScript, zod for the settings file, launchd
and the systemd user manager through the existing supervisor and service
registration adapters. No new dependency, runtime, port or component.

## Constitution Check

Deterministic tests decide (IV): parser, domain and use case tests on fakes,
the composed upgrade on a synthetic supervisor, and the disposable bundle
installation. Code follows `docs/architecture/code.md`: decisions in the pure
domain, the new use case in `src/app` with its effects behind ports, adapters
and wiring only in `src/adapters` and `src/main.ts`. Docs stay current (X).

## Design

- **Record** (`src/domain/installation-settings.ts`): the installation's
  `services` list stays the one record of what runs; a service is on exactly
  when it is listed. A new optional `addresses` object keeps, per optional
  program (only `studio-web`), `{ host, port }`. Pure
  functions: `serviceOn(settings, program)`, `healthUrl(address)`,
  `withoutService(settings, program, address)` and
  `withService(settings, entry, address)`, `addressFromArgs(args)`, and the
  derivations `managedUnits(settings)` (the non-Runner units to stop and
  start) and `healthChecks(settings)` (recorded URLs, plus Studio's
  unauthorized catalog check when Studio is listed); candidate validation
  already takes its programs from the recorded `services`, unchanged.
  `healthUrl` checks a wildcard host on the matching loopback. Settings from before
  this feature parse unchanged and list the web app, so it is on.
- **Arguments** (`src/domain/command.ts`): `--no-studio-web` on `up` and
  `install` sets `studioWeb: false` (default `true`). `configure` takes
  `--studio-web off|on`, and with `on` only, `--web-host` (loopback or
  wildcard, the list `install` already enforces, moved to the domain) and
  `--web-port`; it refuses `--studio-web` with `--preview-host`.
- **`up`** (`src/app/up.ts`): builds the web app's service command only when
  on, checks its port only when on, and races only the processes it started.
  `install` (`src/main.ts`) records `addresses["studio-web"]` always and the
  web health URL only when on, so registration, validation, supervision and
  health follow the services `up` passed.
- **Configure** (`src/app/configure-service.ts`): a use case with ports
  `stop`, `save`, `remove`, `portFree`, `validate`, `register`, `start`,
  `healthy`, `report`. Off: already off → report, 0; take the address from
  the record, else the registered arguments, else refuse (2, no change); stop the
  unit (the supervisor's stop also disables it: `systemctl --user stop` and
  `disable`, or `launchctl bootout` and `disable`) (failure: settings
  unchanged, 1); save settings without it; remove its definition; check
  health of the remaining services. On: already on → 0 (a different given
  address → 2); choose address, refuse a wildcard/loopback violation, a
  collision with Studio's or PostgreSQL's port or a busy port (2, no
  change); validate the installed web app; register the definition (an
  existing file → 2 naming it); save settings with it; start it; check
  health. `main.ts` wires it inside `managedConfigure` after the existing
  lock, journal, state and definition checks.
- **Adapters**: `writeInstallationSettings` (private temporary file, fsync,
  rename, directory sync) in `src/adapters/installation-settings.ts`;
  `removeServiceDefinition` in `src/adapters/register-services.ts` (only the
  installation's own definition path, then `daemon-reload` on systemd).
  Stopping and starting one unit reuse `createSupervisor` with that unit.
- **Upgrade** keeps its code and never writes `installation.json`; `supervision()` in `main.ts` takes its units and
  probe checks from the new domain derivations, so tests prove both states.

- **After the rebase on PR #136, #140 and #145**: the dashboard is always
  installed (Alan's decision) and has no switch; `configure --studio-web on`
  reserves its port, read from its registered arguments. `doctor`'s
  installation view (PR #140) reads the web port through
  `serviceOn`/`serviceAddress`, and one atomic writer replaces
  `installation.json` for both `configure --studio-web` and
  `--release-repository`.

## Coordination

Branch `931-single-binary` changes `main.ts`, service registration and
definitions. This change adds one optional settings field, one exported
function in `register-services.ts`, and small edits in `main.ts`
(`supervision`, `managedConfigure`, `install`), so either branch rebases
with local conflicts only.

## Validation

`bun run check:fast`, `bun run check`; the two new adapters get integration
tests on a temporary folder (settings replaced atomically and privately, the
previous file kept when the write fails; only the installation's own
definition removed); focused integration, run directly:
`apps/cli/test/integration/managed-upgrade.test.ts` (composed upgrade and
rollback with the web app off and on) and
`apps/cli/test/integration/installed-release.test.ts` (real bundle install
with `--no-studio-web`, configure off/on and upgrades in both states).
Screenshots of the changed docs pages in the disposable browsers.

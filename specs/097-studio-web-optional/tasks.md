# Tasks: Studio web app on by default, can be turned off

- [x] T001 Domain: `addresses` in the settings schema and the pure functions
  `serviceOn`, `healthUrl`, `withService`, `withoutService`,
  `addressFromArgs`, `managedUnits`, `healthChecks` in
  `apps/cli/src/domain/installation-settings.ts`; tests in
  `apps/cli/test/installation-settings.test.ts`, including settings from
  before this feature (FR-008, FR-009, FR-010).
- [x] T002 Arguments: `--no-studio-web` on `up`/`install`, `configure
  --studio-web off|on [--web-host] [--web-port]` and its refusals in
  `apps/cli/src/domain/command.ts`; tests in `apps/cli/test/command.test.ts`
  and `apps/cli/test/configure.test.ts` (FR-001, FR-003, FR-005).
- [x] T003 `up` without the web app in `apps/cli/src/app/up.ts`; tests in
  `apps/cli/test/up.test.ts` for no web process, no port check and the
  managed services passed to installation (FR-002, FR-003).
- [x] T004 Configure use case `apps/cli/src/app/configure-service.ts` with
  fake-port tests in `apps/cli/test/configure-service.test.ts`: off, on,
  idempotence, `on` with a different address refused, refusals before
  effects, stop failure keeps settings, an already stopped service, old
  settings without addresses (address from arguments, else refused), an
  existing definition refused with its path, a removal failure after the
  settings were saved, and a health failure leaving the service recorded on
  (FR-004, FR-005, FR-006, CI-002).
- [x] T005 Adapters and wiring: `writeInstallationSettings`,
  `removeServiceDefinition`, `install` recording, `supervision()` from the
  domain derivations, `managedConfigure` dispatch in `apps/cli/src/main.ts`;
  integration tests of both adapters in
  `apps/cli/test/integration/installation-settings.test.ts` and
  `apps/cli/test/integration/service-definitions.test.ts` (FR-001, FR-007,
  FR-009).
- [x] T006 Integration: composed upgrade and rollback with the web app off and
  on in `apps/cli/test/integration/managed-upgrade.test.ts`, where a failing
  web app validator would refuse the upgrade only when the web app is on, and
  `installation.json` is unchanged after each upgrade; real bundle
  install with `--no-studio-web`, configure off/on twice and upgrades with
  the web app off in `apps/cli/test/integration/installed-release.test.ts`,
  checking the web unit is unknown to the service manager after off
  (SC-001, SC-002, SC-003, CI-001). Prove CI-001 and CI-002 fail without
  the behavior.
- [x] T007 Docs: `docs/architecture/distribution.md`, `docs/status/build.md`,
  `AGENTS.md`, `apps/cli/AGENTS.md`; `docs/product` and the other
  architecture pages say nothing of the web app always running (checked);
  existing files under `specs/` stay unchanged by instruction. Checks, focused
  integration, screenshots of changed pages.

- [x] T008 After the rebase on PR #136, #140 and #145: `doctor`'s
  installation view reading `serviceOn`/`serviceAddress`, one atomic settings
  writer shared with `updateReleaseRepository`, the dashboard's port reserved
  when the web app turns on; view test in
  `apps/cli/test/integration/installation-settings.test.ts` and the
  dashboard-port refusal in
  `apps/cli/test/integration/installed-release.test.ts` (FR-010, FR-011).

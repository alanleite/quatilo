# Feature Specification: Studio web app on by default, can be turned off

**Feature Directory**: `specs/097-studio-web-optional`

**Created**: 2026-12-15

**Status**: Implemented

**Input**: The Studio web app stays on by default and can be turned off at
install and configure time; a pilot company runs only its own app on the
Studio API and must not run the Studio web app.

## Clarifications

### Session 2026-12-15

Delegated mode: no person answers this session; each answer is the
recommended one and follows the maintainer's decision of 15/12/2026 (the web
app stays on by default with an option to turn it off at install/configure).

- Q: Where is "off" recorded? → A: In the installation's settings file: the
  web app is on exactly when its service is among the installation's
  recorded services. The settings also record the web app's address, so a
  later "on" reuses it. No other file records it.
- Q: How is an installation from before this feature read? → A: Its
  settings list the web app's service, so it is on. Nothing migrates its files.
- Q: Can `--web-host`/`--web-port` change the address of a web app that is
  already on? → A: No. "On" when already on changes nothing; a different
  address is refused with the advice to turn it off and on again.
- Q: Can `configure --studio-web` be combined with `--preview-host`? → A: No;
  one change per `configure` run, so each has one outcome.
- Q: What does `up --no-studio-web` do with `--web-host`/`--web-port`? → A:
  Nothing; they are accepted and unused. `install --no-studio-web` records
  them for a later "on".
- Q: Once the bundle registers the dashboard as a default loopback service
  (PR #136), does it get the same switch? → A: No, by Alan's decision of
  15/12: the dashboard is always installed; only the Studio web app can be
  turned off.

## User Scenarios & Testing

### User Story 1 - Install without the Studio web app (Priority: P1)

An operator whose company uses its own app on the Studio API installs
Quatilo with `--no-studio-web`. Studio, the Orchestrator and the Runner run
as services; no Studio web app service exists, no port is taken for it, and
the installation records that the web app is off.

**Independent Test**: install from a disposable bundle with the flag and
check the registered services, the settings and that the web port is free.

**Acceptance Scenarios**:

1. **Given** a new installation folder, **When** the operator runs `install
   --no-studio-web`, **Then** four services are registered and running
   (Studio, the Runner, the Orchestrator and the dashboard), none
   for the web app, its port answers nothing, and the settings record the web
   app as off with its address.
2. **Given** the same command without the flag, **Then** the five services are
   registered as before.
3. **Given** `quatilo up --no-studio-web`, **Then** PostgreSQL, Studio, the
   Runner and the Orchestrator start, the web app does not, and its port is
   not checked or taken.

### User Story 2 - Upgrade keeps the web app off (Priority: P1)

An operator upgrades an installation whose web app is off. The upgrade never
creates, starts or restarts a web app service; validation of the candidate,
the check of the service definitions, the health checks and a rollback all
work without it. An installation with the web app on upgrades as before.

**Independent Test**: upgrade and roll back a disposable installation with
the web app off, and one with it on.

**Acceptance Scenarios**:

1. **Given** an installation with the web app off, **When** an upgrade
   succeeds, **Then** the new version runs Studio, the Orchestrator and the
   Runner, healthy, and no web app service exists.
2. **Given** the same installation, **When** the candidate's migration fails,
   **Then** the previous version is restored, healthy, still without the web
   app.
3. **Given** an installation with the web app on, **Then** the upgrade stops,
   validates, starts and checks the web app as before.

### User Story 3 - Turn the web app off or on later (Priority: P2)

An operator runs `quatilo configure --studio-web off` or `on` on an existing
installation. Off stops and removes the web app's service and updates the
settings and health checks; on registers and starts it on the recorded or
given address and checks the installation's health. Running either when the
web app is already in that state changes nothing.

**Independent Test**: turn a disposable installation's web app off and on,
twice each, and check services, settings, port and health.

**Acceptance Scenarios**:

1. **Given** the web app on, **When** `configure --studio-web off`, **Then**
   its service is stopped and removed, the settings no longer list it, its
   port answers nothing, and the other services keep running.
2. **Given** the web app off, **When** `configure --studio-web on`, **Then**
   its service is registered and running on the recorded address and the
   installation is healthy.
3. **Given** the web app already off (or on), **When** the same command runs
   again, **Then** nothing changes and the command succeeds; `on` with an
   address other than the running one is refused without a change, with the
   advice to turn it off and on again.
4. **Given** `on` with a port in use, a port equal to Studio's or
   PostgreSQL's, or an address other than loopback or wildcard, **Then** the
   command is refused before any change.
5. **Given** an installation from before this feature whose web app service
   is stopped and disabled by hand, **When** `configure --studio-web off`,
   **Then** the service is removed and the settings record it off.

### Edge Cases

- An upgrade or recovery left unfinished: configure refuses, as today.
- Another command holds the installation lock: configure refuses, as today.
- The web app does not stop: the settings are not changed.
- A definition file left at the web app's path by an interrupted command:
  `on` refuses and names the file.
- The web app starts but the installation is not healthy: the command reports
  failure; the service stays registered and the settings record it on.

## Requirements

### Functional Requirements

- **FR-001**: `quatilo install --no-studio-web` MUST register no Studio web
  app service, check and take no port for it and add no health check for it,
  and MUST record in the installation's settings that the web app is off and
  the address `--web-host`/`--web-port` give (or the defaults).
- **FR-002**: Without `--no-studio-web`, `install` and `up` MUST behave as
  before: the web app on, on the given or default address.
- **FR-003**: `quatilo up --no-studio-web` MUST start everything except the
  web app and MUST NOT check its port.
- **FR-004**: `quatilo configure --studio-web off` MUST, under the
  installation lock and the existing journal rule, stop the web app's
  service, record the web app as off with its address, remove its health
  check and service definition, and confirm the remaining services are
  healthy.
- **FR-005**: `quatilo configure --studio-web on [--web-host <address>]
  [--web-port <n>]` MUST, under the same lock and rule, use the given or
  recorded address (the defaults when neither exists), refuse an address
  other than loopback or wildcard, a port equal to Studio's or PostgreSQL's
  or in use, validate the installed version's web app against the workspace,
  register and start its service, record it on with its health check, and
  confirm the installation is healthy.
- **FR-006**: `configure --studio-web off` when already off and `on` when
  already on MUST change nothing and succeed, except that `on` naming an
  address other than the recorded one is refused (exit 2) without a change.
  `--web-host` and `--web-port` without `--studio-web on` are refused.
- **FR-007**: `quatilo upgrade` MUST use only the installation's recorded
  services: with the web app off it never validates, creates, starts,
  restarts or checks a web app service, and rollback restores the services
  as recorded.
- **FR-008**: An installation whose settings predate this feature MUST be
  read as recording its services as they are, so a listed web app is on;
  nothing rewrites its files until an operator runs `configure --studio-web`.
- **FR-009**: The health checks, the services that are stopped and started,
  and the services validated MUST derive from the recorded services (the
  first two through a pure domain function each, validation from the
  recorded list itself), and one domain function MUST say whether a service
  is on, for the later `doctor` and `status` commands.
- **FR-010**: The record MUST be per service (the listed services and each
  optional service's address), with the Studio web app as its only optional
  service; the dashboard is always installed, and turning the web app on
  refuses the dashboard's port.
- **FR-011**: `quatilo doctor` MUST read an installation's web port from its
  recorded services and address, so an installation without the web app gets
  no check or warning for it.

### Key Entities

- **Installation settings** (`installation.json`): already list the
  installation's services; now also the address of each optional service,
  kept while it is off.

## Out of Scope

- A Studio web app source copy, `init --web`, or the "Build your own app" guide.
- The `doctor`, `status`, `logs` and `uninstall` commands.
- Turning off Studio, the Orchestrator or the Runner.
- Changing the address of a web app that is on, other than off then on.
- Merging the bundle's executables, or any switch for the dashboard, which is
  always installed.
- Cleaning up a definition left by an interrupted `configure` automatically.

## Deployment Context

- The CLI runs on the operator's machine (macOS arm64 with launchd or Linux
  x86-64 with the systemd user manager) as the installation's owner. The web
  app listens on loopback or a wildcard address of that machine; a company's
  own app reaches Studio through its own proxy.

## Critical Invariants

- **CI-001**: An upgrade of an installation with the web app off never
  creates, starts or checks a web app service, and with the web app on still
  does (FR-007).
- **CI-002**: `configure --studio-web off` never records the web app off while
  its service may still be running (FR-004).

## Success Criteria

### Measurable Outcomes

- **SC-001**: A disposable installation made with `--no-studio-web` runs four
  healthy services and its web port refuses connections.
- **SC-002**: A disposable installation with the web app off upgrades and rolls
  back with every service healthy and still no web app service; with the web
  app on, the same tests pass as before.
- **SC-003**: `configure --studio-web off` then `on` returns the web app to the
  same address, healthy; repeating either command changes no file and no
  service.
- **SC-004**: Each refusal in FR-005 and FR-006 happens before any service or
  file changes.

## Assumptions

- Every installation made by `install` has a managed Runner, so `configure`
  keeps its current precondition.
- The address is recorded even when the web app is on, so `doctor` and
  `status` read it from one place; an installation from before this feature
  has no recorded address and `configure --studio-web off` takes it from the
  registered service's `--host` and `--port` arguments, and refuses without a
  change when they cannot be read. A wildcard address is checked on the
  matching loopback. With `--no-studio-web`, the unused web port may equal
  Studio's or PostgreSQL's; `configure --studio-web on` refuses it then.
- An installation that turned the web app off by hand (as the HM installation
  does after each upgrade) must first upgrade to a version with this feature,
  which starts the web app once, and then run `configure --studio-web off`.

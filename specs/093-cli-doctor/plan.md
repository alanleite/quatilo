# Implementation Plan: `quatilo doctor` and the session image at install

## Technical Context

Bun and TypeScript in `apps/cli`, with its existing Docker, Processes and Files
ports and one new port for machine facts. No new dependency or cross-cutting
technology. The CLI owns doctor and the install download; it starts Studio's,
the Orchestrator's and the Studio web app's existing `validate` commands as
processes and never imports them.

## Constitution Check

- IV, VIII: every check is a deterministic decision tested with fakes, and every
  new port operation passes one contract suite on the fake and the real adapter.
  The real run on this machine is attached as evidence; Linux linger detection on
  a real systemd host and the Docker Desktop setting on a machine with Docker
  Desktop are labeled unproven if they are not run there.
- VI: credentials are read only to tell empty from non-empty; nothing of them is
  printed. The Runner's no-pull rule during runs is unchanged.
- IX: the smallest set of checks the maintainer listed; ports, adapters and fakes
  follow the recorded code structure and need no further justification.

## Design

- **Domain** `src/domain/doctor.ts`: a check is `{ status, subject, detail, fix? }`.
  Pure functions turn observations into checks: the Docker version, free bytes,
  a port and whether the installation owns it, the image presence and pull
  result, the credential files the workspace needs (from `opencode.json` and
  `models.yaml`, reusing `declaredProviders` and `parseModels` from
  `@quatilo/contracts`), environment entries and links in the credentials
  folder, validator output, linger and Docker at login. One function formats a
  line and one gives the exit code.
- **Command** `src/domain/command.ts`: `doctor [--data] [--workspace --credentials]
  [--port] [--database-port] [--web-port] [--web-host] [--pull]`. Ports stay
  `null` when not given, so the installation's ports apply before the defaults.
  `--workspace` and `--credentials` go together.
- **Ports** (`src/ports.ts`):
  - `Docker.version()` answers `missing`, `silent` or `answers` with the server
    version; `Docker.pull(image)` answers whether the image was downloaded.
  - `Processes.capture(command, env)` runs a command to its end and answers its
    exit code and standard error, capped, for the validators.
  - `Files.entries(folder)` lists every entry at any depth without following
    links, as relative path and kind, or `null` when it is not a readable folder.
  - New `Machine`: `freeBytes(path)` on the disk of the nearest existing folder,
    `linger(user)` from systemd's linger folder (null when there is none), and
    `dockerAtLogin()` from Docker Desktop's settings (`AutoStart`) and Colima's
    Homebrew LaunchAgent. The adapter takes those locations as options so the
    contract suite runs on a temporary folder.
- **Use cases**: `src/app/doctor.ts` reads through the ports, calls the domain
  and prints each line; the installation view (`installation.json` and
  `state.json`) arrives as a loader function from `main.ts`, which reuses
  `readInstallationSettings`. Validators run from `<data>/current` for an
  installation, otherwise from the running CLI's own bundle or repository; when
  those programs are absent (a lone bootstrap binary) the workspace check is a
  warning telling where to run it. `src/app/session-image.ts` makes sure the
  pinned image is present, downloading it once; doctor `--pull` and `install`
  share it.
- **Install**: after its argument checks, including a new refusal of an
  existing data folder ahead of the download (the creation itself still
  refuses an existing folder), and before creating the data folder, `install`
  calls the shared use case and returns 2 on failure.
- **Docs**: distribution.md (operator commands, the doctor checks, install
  downloading the image), Build status (Distribution), `apps/cli/AGENTS.md`,
  README (the doctor step), the CLI usage text. Screenshots of the changed site
  pages in the disposable browsers.

## Validation

`bun run check:fast`, `bun run check`, the focused integration contract files
for Docker, processes, files and machine, and a real `bun run quatilo doctor`
on this machine with and without the example workspace. Each critical
invariant's test is shown to fail with the behavior broken on purpose.

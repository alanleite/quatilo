# Feature Specification: `quatilo init` and the first account

**Feature Directory**: `specs/094-cli-init`

**Created**: 2026-12-15

**Status**: Implemented

**Input**: The maintainer's distribution decisions of 2026-12-15: `quatilo init`
creates the default workspace with no Bun or npm needed, and `init`/`up` create
the first account. `init --demo`, embedded plugins, `doctor` and the install
script are other pull requests.

## Clarifications

### Session 2026-12-15

Delegated mode: no person answers this session; each question takes its
recommended answer, as the maintainer's decisions settle the direction.

- Q: Bet's two steps and change's spec require two people. How does one person
  work alone with the default flows? → A: The default workspace requires the
  roles, not two people: those three rules become one person, and every role
  they list is still required, so one person holding product and engineering
  finishes them, while with separate product and engineering people it still
  takes two of them.
- Q: Which username does `init` write in the team? → A: The operating system
  user name, lowercased, with every character a username refuses replaced by
  `-`, leading characters that are not a letter or digit removed and cut to 64;
  `quatilo` when nothing is left. Its name is that username and its email
  `<username>@localhost`, both for the person to edit.
- Q: Which roles does that member hold? → A: Every role a flow's rule or an
  execution's restart names in the default workspace.
- Q: How do `up` and `install` know Studio has no account? → A: Studio decides
  it, atomically, in its own account creation, so the CLI never reads the
  database.
- Q: Which member gets the first account? → A: The member whose username is the
  one `init` derives from the operating system user; otherwise the first member
  of the first team file, in file order.
- Q: What if the first account cannot be created? → A: `up` and `install` go on
  and say how to create one with `quatilo user add`; the services do not need
  an account to run.
- Q: When is the password shown? → A: As soon as the account exists, before
  the services start, so a later startup failure cannot hide it.
- Q: Does the folder convention also default `--data`? → A: No. Only
  `--workspace` and `--credentials`, as decided; `--data` keeps its default.

## User Scenarios & Testing

### User Story 1 - A starting folder with no repository (Priority: P1)

A person with only the `quatilo` binary runs `quatilo init my-company` and gets
`my-company/workspace`, the default workspace, and `my-company/credentials`, a
private folder that says which provider key files the default models need.

**Independent Test**: run `init` from a compiled binary outside the repository
and validate the workspace with Studio, the Orchestrator and the Studio web app.

**Acceptance Scenarios**:

1. **Given** a folder that does not exist, **When** `quatilo init <folder>`
   runs, **Then** `<folder>/workspace` holds the team, the flows `idea`, `bet`,
   `change`, `learning`, `fix` and `feedback`, the catalog, `models.yaml`,
   `studio.yaml` and `round.md`, the skills, the execution `implement` with its
   listener and example services, `opencode.json` and `studio-navigation.json`,
   and no plugin registry; `<folder>/credentials` is private to its owner and
   holds a README naming the provider key file of the default model and of the
   fallback model, `openrouter` and `opencode-go` today, and saying that any
   other provider a step or agent names needs its own file.
2. **Given** that workspace, **When** Studio, the Orchestrator and the Studio
   web app validate it, **Then** each accepts it.
3. **Given** the team `init` wrote, **Then** it lists one member, the person who
   ran `init`, holding every role the default flows and execution name.
4. **Given** `<folder>/workspace` or `<folder>/credentials` exists and is not
   an empty folder, **When** `init` runs, **Then** it refuses, names the path
   and writes nothing.
5. **Given** a release binary with no repository, Bun, npm or network, **When**
   `init` runs, **Then** it writes the same workspace as from the repository.

### User Story 2 - The first account (Priority: P1)

The person runs `quatilo up` or `quatilo install` on a new installation and is
told the username and a generated password once, so they sign in without a
separate `user add`.

**Acceptance Scenarios**:

1. **Given** Studio has no account, **When** `up` or `install` prepares the
   database, **Then** it creates an account for the team member the person is,
   or the first member, through Studio's own account creation, and prints the
   username and password once, as soon as the account exists; the password is
   in no file.
2. **Given** Studio has an account, **When** `up` or `install` runs again,
   **Then** no account is created and no password is printed.
3. **Given** the account cannot be created, **Then** startup goes on and the
   person is told how to create one.

### User Story 3 - No folder flags inside the folder (Priority: P2)

**Acceptance Scenarios**:

1. **Given** the current folder holds `workspace` and `credentials`, **When**
   `up` or `install` runs without `--workspace` or `--credentials`, **Then**
   they use `./workspace` and `./credentials`.
2. **Given** the current folder holds both and one or both flags are given,
   **Then** each given flag wins and the other uses its default.
3. **Given** the current folder lacks either folder and a flag is missing,
   **Then** the command refuses as before.

### Edge Cases

- An operating system user name with no valid character gives `quatilo`.
- An empty existing `workspace` or `credentials` folder is used, and the
  credentials folder is made private to its owner.
- `init` never replaces a file: one created while it runs stops `init` at that
  file, which it names, leaving what it wrote.
- A team with no member or that cannot be read: no first account, and the
  person is told why.

## Requirements

- **FR-001**: `quatilo init <folder>` creates the two folders and their files
  from the default workspace the CLI carries, needing no repository, network,
  Bun or npm.
- **FR-002**: `init` refuses, before writing anything, when either folder exists
  and is not empty, and never overwrites a file.
- **FR-003**: The workspace is the repository's example workspace without its
  plugin registry, with a team of the person running `init` holding every role
  its flows and execution name. The example workspace is its only source.
- **FR-004**: The credentials folder is readable only by its owner and its
  README names the provider key files the default and fallback models need.
- **FR-005**: The default flows and execution let one person holding every role
  they name finish every step and restart the execution.
- **FR-006**: `up` and `install` create the first account only when Studio has
  none, decided by Studio in one transaction, with a generated password printed
  once and stored nowhere.
- **FR-007**: `up` and `install` default `--workspace` and `--credentials` to
  `./workspace` and `./credentials` when the current folder holds both.

## Success Criteria

- **SC-001**: A compiled CLI run outside the repository creates a workspace that
  Studio, the Orchestrator and the Studio web app validate.
- **SC-002**: Fast tests cover refusal, the username derivation, the team and
  that its member satisfies every default rule, the credentials README and
  privacy, the member the first account is for, the first account created once
  through `up` and through `install`, its password in no written file, an
  existing account and a failed creation, and the folder defaults.
- **SC-003**: Every implementation of Studio's account store, PostgreSQL
  included, creates a first account only when there is none, also under
  concurrent attempts.

## Critical Invariants

- `init` never overwrites or adds to a non-empty folder (FR-002).
- A first account is created only when Studio has none, and its password is
  never written to a file (FR-006).

## Assumptions

- The person edits the generated name and email; `init` does not ask for them.
- `init` writes no `.env`; code host settings stay optional as today.
- `init` does not copy the Studio web app's code; how that copy is offered is
  not decided.

## Deployment Context

A person on macOS arm64 or Linux x64 with Docker, starting Quatilo for the first
time from a release binary or the repository; existing installations already
have accounts, so the first account is a no-op there. Studio listens on
loopback.

## Out of Scope

`init --demo` and embedded plugins, `doctor`, the install script, downloading
the session image, and a default `--data` from the folder convention.

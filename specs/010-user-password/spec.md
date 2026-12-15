# Feature Specification: Change an account's password

**Feature Directory**: `specs/010-user-password`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: User description (translated from Portuguese and condensed): "There is no way to change the password of an existing account: no command, no API, and `user add` refuses an existing account. Add the operator command `quatilo user password <username>`, and the Studio-level command it calls next to `user-add`, that reads the new password from standard input or a prompt, never from an argument, and replaces the stored hash; existing session tokens of that account stop working. An unknown account exits non-zero with a clear message. The password length rule, 8 to 1024, stays as it is; the maintainer decides separately whether the minimum becomes configurable, so keep the rule in one place. Update the docs that list the CLI commands."

## Clarifications

Run in delegated mode with no open question: the input settles the behaviour, and [spec 007's command contract](../007-studio/contracts/cli.md) settles the rest, such as the data folder and the exit codes. The choices this spec makes where the input is silent are under Assumptions, each a default the maintainer can change in review.

## User Scenarios & Testing *(mandatory)*

Every acceptance scenario MUST have an observable outcome verifiable by a deterministic test or script. Quatilo development specs do not require production metrics.

The person is an **operator**, who runs `quatilo up` and creates the accounts of a company's people (`apps/cli`). The behaviour belongs to **Studio**, whose Authentication port keeps the accounts and whose StudioStore keeps the session tokens.

### User Story 1 - An operator changes a person's password (Priority: P1)

A person forgot their password, or it leaked. The operator runs `quatilo user password ana` and types the new password at a prompt, or pipes it. From then on only the new password signs `ana` in, and every token `ana` already held stops working.

**Why this priority**: Without it, a forgotten or leaked password can only be fixed by recreating the database.

**Independent Test**: Through Studio's use case on the fakes, and through Studio's process against the development database: change a password, then sign in with the old and the new one and call the API with a token from before.

**Acceptance Scenarios**:

1. **Given** the account `ana` with a token from signing in, **When** the operator changes its password, **Then** the command exits 0, the new password signs `ana` in, the old one is refused as a wrong password, and the old token is refused as `unauthenticated`.
2. **Given** no account `bob`, **When** the operator changes `bob`'s password, **Then** the command exits 2 with a message that `bob` has no account, and no account is created.
3. **Given** the account `ana`, **When** the new password has fewer than 8 or more than 1024 characters, **Then** the command exits 2 with the length rule, and the old password and tokens keep working.
4. **Given** `quatilo user password ana extra`, or a username that breaks the username rule, **When** the operator runs it, **Then** it exits 2 with the usage and reads no password.

### Edge Cases

- On a terminal the prompt hides what is typed; Ctrl-C or Ctrl-D at the prompt changes nothing and exits 2.
- Piped, only the first line is the password, as for `user add`.
- The account no longer being in `teams/` does not stop the change.

## Requirements *(mandatory)*

### Functional Requirements

- **FR-001**: `quatilo user password <username> [--data <folder>]` MUST run Studio's `user-password <username> --workspace <folder>` with the data folder's database and workspace, passing standard input, as `user add` runs `user-add`.
- **FR-002**: Studio's `user-password` MUST read the password from a hidden prompt when standard input is a terminal, and otherwise from the first line of standard input; never from an argument.
- **FR-003**: Changing the password MUST replace the stored argon2id hash, so only the new password verifies.
- **FR-004**: Changing the password MUST end every session token of that account: each one is refused as `unauthenticated` from then on.
- **FR-005**: An unknown account MUST exit 2 with a message naming it, changing nothing.
- **FR-006**: A password of fewer than 8 or more than 1024 characters MUST be refused with exit 2 for both `user-add` and `user-password`, from one rule in Studio's domain.
- **FR-007**: The command contract, the Studio architecture page, Build status, Releases and the `AGENTS.md` files that list the commands MUST name the new command; How we work lists no account command.

### Key Entities

- **Account**: a username and the argon2id hash of its password (spec 007).
- **Session token**: a token from signing in, kept as its SHA-256 with its username and expiry (spec 007).

## Success Criteria *(mandatory)*

- **SC-001**: The four acceptance scenarios of User Story 1 pass as tests in `bun run check`.

## Assumptions

- Ending a token sets its expiry to the moment of the change, through Studio's database user, which may already update `quatilo.session_tokens`; no schema or grant changes.
- The password is replaced first and the tokens ended after it, so a sign-in that starts after the change cannot use the old password. A sign-in with the old password already past its check when the change runs can still store its token after the tokens were ended; running the command again ends it. Build status lists it. If ending the tokens fails, the command exits 1 and running it again ends them.
- An updates stream opened before the change is checked only when it opens: it keeps sending its content-free change signals until the client closes it, and the client's next call is refused. Build status lists it.
- `user-add` gets the same hidden prompt on a terminal, since both read the password the same way.
- Exit codes follow `user add`: 0 changed, 1 a defect, 2 invalid arguments, an unknown account, a password outside the rule, or no `state.json`.

## Out of Scope

- A configurable password minimum; the maintainer decides it separately.
- Changing one's own password through the API or the web app, removing accounts, and signing out.

## Deployment Context

The Pilot on one machine: an operator with a shell on the machine runs `quatilo`, the Studio API listens on `127.0.0.1`, and the web app may be opened on the local network.

# Implementation Plan: Change an account's password

**Branch**: `010-user-password` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

## Summary

Add `user-password` to Studio's commands and `user password` to `quatilo`, with a use case `changePassword` in `apps/studio/src/app/accounts.ts`: it checks the password rule, replaces the hash through the Authentication port and ends the account's tokens through the StudioStore port. The length rule moves into one pure function, `passwordProblem` in `apps/studio/src/domain/password.ts`, which `addAccount` and `changePassword` both use.

## Technical Context

Bun and TypeScript, PostgreSQL through `postgres` 4.2.0, as spec 007. No new dependency, table, column or grant: `quatilo_studio` may already update `quatilo.accounts` and `quatilo.session_tokens`.

## Constitution Check

Pure rule in `src/domain`, use case in `src/app`, infrastructure behind the two existing ports, each port's new function in its adapter, fake and contract suite (`docs/architecture/code.md`). No classes. Docs updated in the same change.

## Design

- **Domain** `password.ts`: `passwordLength = { min: 8, max: 1024 }` and `passwordProblem(password)`, the one place the rule lives; a configurable minimum is a change to that line and its callers.
- **Ports**: `Authentication.setPassword(username, password)` answers `"changed"` or `"unknown"`; `StudioStore.endSessions(username, now)` sets the expiry of the account's live tokens to `now`.
- **Use cases** in `accounts.ts`: `addAccount` refuses a password outside the rule (`invalid-password`) before the teams check; `changePassword` refuses it the same way, refuses an unknown account (`unknown-account`), and ends the tokens after the hash changes.
- **Studio's command** (`src/domain/command.ts`, `src/main.ts`): `user-password <username> --workspace <folder>`; `readPassword` in `main.ts` prompts with hidden input on a terminal, decoding it as UTF-8, else reads the first line, for both account commands; what the typed keys make, Enter, Backspace, Ctrl-C and Ctrl-D, is the pure `typePassword` in `password.ts`.
- **quatilo** (`apps/cli`): `user password <username> [--data <folder>]` parsed in `domain/command.ts`; `app/user-add.ts` becomes `app/accounts.ts` with one function that runs either Studio command, so both keep the same state check and environment.

## Tests

- Contract suites: `setPassword` and `endSessions` on the fakes and on PostgreSQL.
- Fast, on the fakes (`apps/studio/test/app/accounts.test.ts`): success with old password and old token refused; unknown account; too-short and too-long password; an account no longer in `teams/`; `addAccount` with a too-short password; `typePassword`.
- The terminal itself, raw mode with no echo, is checked by hand in a pseudo-terminal (`script`), not in `bun run check`.
- Studio's process on the development database (`apps/studio/test/integration/accounts.test.ts`): the same through `user-password`, its exit codes and messages.
- Arguments of both commands; `quatilo user password` runs Studio's `user-password` with the right environment.

## Docs

`specs/007-studio/contracts/cli.md`, `docs/architecture/studio.md` (The first adapters), `docs/status/build.md`, `docs/status/releases.md`, `docs/product/people.md`, `AGENTS.md`, `apps/cli/AGENTS.md`, `apps/studio/AGENTS.md`.

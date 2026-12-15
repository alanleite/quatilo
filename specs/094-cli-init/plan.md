# Implementation Plan: `quatilo init` and the first account

## Technical Context

Bun and TypeScript in `apps/cli` and `apps/studio`, as decided. The CLI owns
`init`, the folder defaults and asking for the first account; Studio owns
accounts and decides whether one exists. No new dependency, runtime or
component.

## Constitution Check

- I: the default workspace stays configuration; `init` copies files and writes a
  team, with no flow in code. Lowering three default rules to one person keeps
  every role required, so the rules stay the company's to change.
- II: approvals stay with people; the generated account is a person's account
  for a listed team member, created through Studio's own account path.
- IV, VIII: refusals and the first-account race are tested on fakes and on
  PostgreSQL; the compiled binary is proven outside the repository.
- VII: the generated password is printed once and stored nowhere; credentials
  stay in the company's folder, created private.
- IX: no new port. The template is an adapter that reads the example workspace
  from the repository, or from an asset embedded in the release binary, as the
  Studio web app already does with its page.

## Design

- **Template asset.** `quatilo build-assets <file>` writes
  `quatilo-workspace-template.json`: every file of `examples/workspace` except
  `plugins/plugins.yaml`, `.env` and `node_modules`, with the roles its flows'
  rules and executions' `restart.roles` name and the providers of the default
  and fallback models of `models.yaml`. The example workspace holds only text
  files with no executable bit; reading refuses a file that is not UTF-8 text.
  The example gains `studio-navigation.json`, the Studio web app's default
  navigation, so the workspace carries it. `scripts/release-build.ts` builds it and
  passes it to the CLI's compile as `--asset`, as for the Studio web app. The
  bundled CLI reads it from `Bun.embeddedFiles`; from the repository it reads
  `examples/workspace` directly. Adapter: `src/adapters/workspace-template.ts`.
- **Domain** (`src/domain/init.ts`, pure): the username from the operating
  system user, the team YAML, the credentials README, the files to write and the
  member a first account is for; folder defaults in `src/domain/command.ts`
  (`--workspace` and `--credentials` optional, resolved in `main.ts`).
- **Use case** (`src/app/init.ts`): checks both paths are missing or empty
  folders, creates them owner-only and makes the credentials folder owner-only
  even when it existed, writes each file with no overwrite, and stops at the
  first file that already exists, naming it. `Files` gains
  `entries` (names in a folder, null when it is no folder) and `createFile`
  (a new owner-only file, refusing an existing one, parents created), each in
  the fake, the contract and both contract tests.
- **First account** (`src/app/up.ts`, which `install` runs with its
  `startManaged` port): after the schema is prepared and before the services
  start, read the teams, pick the member, and run Studio's
  `user-add <username> --workspace <w> --first` with a password from the
  randomness port's `secret` (32 hexadecimal characters, inside Studio's 8 to
  1024 rule) on standard input. Exit 0: report the username and password at
  once; exit 3: an account exists, say nothing; another code: report how to
  create one and go on. The password goes to no file and no environment. `Processes.run` takes `{ text }` as standard input; fake, contract
  and adapter updated.
- **Studio**: `user-add --first` calls a new `addFirstAccount` use case over
  `Authentication.addFirstAccount`, which inserts only when `quatilo.accounts`
  is empty, inside a transaction holding a lock on the table so two first
  accounts cannot both be created. Exit 3 and no output when an account exists.
  Contract suite on the fake and PostgreSQL, with concurrent attempts.
- **Default flows**: `bet.evidence`, `bet.decision` and `change.spec` take
  `minPeople: 1` with both roles. Studio's rule requires every listed role from
  the counted people (`apps/studio/src/domain/rule.ts`), so separate product
  and engineering people still both approve. A fast test runs each example
  rule: one product person alone does not finish it, product and engineering
  people do, and one person holding both does. The example workspace test,
  its README and the product page's flow illustration follow.
- **Docs**: product workspace page (quick start names `quatilo init`),
  distribution page (init, folder defaults, first account), Studio's page
  (`--first`), Build status, Releases, README, `apps/cli/AGENTS.md`,
  `apps/studio/AGENTS.md`, the example README. `specs/007-studio/contracts/cli.md`
  stays unchanged: this work must not modify existing specs, so the docs pages
  carry the new commands.

## Validation

Fast tests: command parsing and defaults, init domain (username derivation:
case, replaced characters, leading characters, the 64 cut and the fallback;
team; README; member choice, including the first member of the first file) and
use case (refusals, no overwrite, a file created meanwhile, private
credentials), the first account in `up` and with `startManaged` (created and
reported before services, existing, failed, no member, the password in no
written file or environment), Studio's `--first` parsing and use case, and the
example rules for one and two people.
Integration, run directly: the Files, Processes and Authentication contracts on
real adapters and PostgreSQL, a compiled CLI running `init` outside the
repository with Studio, Orchestrator and Studio web app validating the result,
and `app-up.test.ts` for the first account through a real `up`. Critical
invariants: break the non-empty refusal and the "only when none" condition and
see their tests fail.

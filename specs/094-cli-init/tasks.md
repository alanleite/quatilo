# Tasks: `quatilo init` and the first account

- [x] T001 Studio: `Authentication.addFirstAccount` (adapter, fake, contract
  with concurrent attempts), `addFirstAccount` use case, `user-add --first`
  with exit 3; fast tests and the PostgreSQL contract test.
- [x] T002 CLI ports: `Files.entries`, `Files.createFile` and
  `Files.makePrivate`, `Processes.run` with `{ text }` input; fakes, contracts
  and both contract tests.
- [x] T003 CLI domain and use case for `init`; the template adapter and
  `build-assets`; `scripts/release-build.ts` embeds the asset; fast tests for
  the username derivation, team, README, member choice, refusals, a file
  created meanwhile and credentials privacy.
- [x] T004 CLI command: `init <folder>`, optional `--workspace` and
  `--credentials` with the folder defaults, each flag winning on its own; fast
  tests.
- [x] T005 First account in `up`, and so in `install` through `startManaged`:
  reported at once, nothing on exit 3, a hint on failure, the password in no
  written file or environment; fast tests on both paths and `app-up.test.ts`.
- [x] T006 Default flows: one person with both roles for `bet` and
  `change.spec`, `studio-navigation.json` in the example; the example workspace
  test, and a test that runs each example rule for one and two people.
- [x] T007 Integration: compiled CLI `init` outside the repository validated by
  Studio, the Orchestrator and the Studio web app.
- [x] T008 Docs, critical-invariant proofs, checks and page screenshots.

## Follow-ups from review

- [ ] T009 [follow-up] needs decision: create no local first account when a company plugin replaces sign-in at `specs/094-cli-init/spec.md` FR-006, raised by `claude-agent/sonnet` (artifact review, round 1); only local accounts exist today.
- [ ] T010 [follow-up] needs decision: print the generated password only when standard error is a terminal at `apps/cli/src/app/up.ts`, raised by `claude-agent/sonnet` (artifact review, round 1); a service log could keep it, a new behavior beyond the spec.
- [ ] T011 [follow-up] needs decision: let Studio answer "accounts exist" before checking the team, so an installation with accounts and a team Studio refuses hears nothing about a first account, at `apps/studio/src/app/accounts.ts` (`addFirstAccount`), raised by `claude-agent/sonnet` (code review, round 2); it needs a new Authentication operation beyond the plan.

# Tasks: Change an account's password

**Input**: [spec.md](spec.md) and [plan.md](plan.md)

## User Story 1 - An operator changes a person's password (P1)

- [x] T001 [US1] The password rule in one function, `passwordProblem`, in `apps/studio/src/domain/password.ts`
- [x] T002 [US1] `Authentication.setPassword` and `StudioStore.endSessions` in `apps/studio/src/ports.ts`, with their adapters, fakes and contract suites
- [x] T003 [US1] `changePassword` in `apps/studio/src/app/accounts.ts`, and `addAccount` checking the rule, with fast tests in `apps/studio/test/app/accounts.test.ts`
- [x] T004 [US1] Studio's `user-password` command and the hidden prompt in `apps/studio/src/domain/command.ts` and `apps/studio/src/main.ts`, tested as a process with piped input in `apps/studio/test/integration/accounts.test.ts`; the prompt's keys in `typePassword`, tested on the fakes; the terminal checked by hand in a pseudo-terminal
- [x] T005 [US1] `quatilo user password` in `apps/cli/src/domain/command.ts`, `apps/cli/src/app/accounts.ts` and `apps/cli/src/main.ts`, with tests in `apps/cli/test/`
- [x] T006 [US1] Docs: spec 007's command contract, Studio's architecture page, People, Build status, Releases and the `AGENTS.md` files

## Follow-ups from review

- [ ] T007 [follow-up] needs decision: a sign-in already past its password check when the password changes can store a token after the tokens were ended, at apps/studio/src/app/accounts.ts:84, raised by openai/gpt-6.1-sol and claude-agent/sonnet (code review, round 1); closing it means checking the password again in `signIn` after storing the token, which doubles the argon2id cost of every sign-in, or recording when a password changed, a schema change; the spec and Build status say running the command again ends it
- [ ] T008 [follow-up] needs decision: an automated test of the hidden prompt in a real terminal, at apps/studio/test/integration/accounts.test.ts, raised by openai/gpt-6.1-sol and claude-agent/sonnet (code review, round 1); it needs a pseudo-terminal in the tests, a mechanism the plan does not have; the keys are tested through `typePassword` and the terminal was checked by hand
- [ ] T009 [follow-up] needs decision: arrow keys and other escape sequences typed at the prompt become part of the password, at apps/studio/src/domain/password.ts, raised by claude-agent/sonnet (code review, round 1); hardening beyond the spec

# Tasks: Distribution and upgrade

## Design and packaging

- [x] T001 Record the maintainer's December 11 and 14 decisions in the architecture and feature contract.
- [x] T002 Verify private-repository authentication, asset integrity and refusal cases with an HTTPS request stand-in.
- [x] T003 Prove complete executable builds on both platforms without publishing unmerged code.
- [x] T004 Build and verify both platform bundles with the common manifest and SQL fingerprint.
- [x] T005 Assemble, upload and expose a draft release only after both platform assets match.

## Managed installation and upgrade

- [x] T006 Install fresh binaries and register the local user services without adopting an existing application.
- [x] T007 Compare current and staged versions, validate configuration before stopping services, and exercise refusal paths.
- [x] T008 Drain or force a managed Runner, persist its fence and hold automatic restart during the switch.
- [x] T009 Dump the owned database and run the shared ordered migrations while local writers are stopped.
- [x] T010 Recover the prior package only after verifying its database history and report failed recovery.
- [x] T011 Test normal switch, migration and rollback in a disposable binary installation and test persistent systemd supervision.

## Verification

- [x] T012 Demonstrate the critical invariant tests fail when the protected behavior is absent.
- [x] T013 Run and record the fast check, full check, focused integration and visual review. The merge queue runs the full integration suite before merge.
- [x] T014 Converge on the feature requirements and run the two-model code review.
- [x] T015 Open the pull request (PR #107) with check evidence and leave publication to the main workflow after merge.

## Follow-ups from review

- [x] T035 [follow-up] high: private-repository authenticity policy was pending at `specs/039-release-pipeline/spec.md`, found by claude-agent/sonnet (artifact review, round 2). The maintainer chose authenticated private GitHub Releases on December 14.
- [x] T036 [follow-up] high: the supervisor can restart a drained Runner during the switch, found by claude-agent/sonnet (artifact review, round 2). Covered by the supervisor stop, persistent startup hold and Runner fence tests.
- [ ] T037 [follow-up] needs decision: define how upgrade handles withdrawal of the installed release when the newest remaining release is older, at `apps/cli/src/app/upgrade.ts`, raised by claude-agent/sonnet (code review, round 1); this is a release rollback policy beyond ordering complete published commits.
- [ ] T038 [follow-up] needs decision: define a dump timeout or storage limit for large installations, at `apps/cli/src/adapters/installation-database.ts`, raised by claude-agent/sonnet (code review, round 1); acceptable backup limits depend on installation size and are not part of the approved backup contract.
- [ ] T039 [follow-up] needs decision: define retention for successful and failed upgrade dumps, at `apps/cli/src/adapters/installation-database.ts`, raised by claude-agent/sonnet (code review, round 2); automatically removing old backups requires an operator policy.

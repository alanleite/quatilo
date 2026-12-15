# Tasks: Workspace links

## Phase 1: Tests and implementation

- [x] T001 Add root, nested, case-varied, directory and symbolic-link alias disk
  regressions, including a named symlink's hard-linked target, an inaccessible
  workspace or credentials folder, a dangling environment link and rejected
  environment files, hard links and symbolic links in credentials.
- [x] T002 Demonstrate that the disk regression fails against the old behavior.
- [x] T003 Scan environment targets and filter hard links and symbolic links in
  `apps/runner/src/adapters/disk-run-folders.ts`.
- [x] T004 Add real-container sentinel assertions in
  `apps/runner/test/integration/run-as-user.test.ts`.
- [x] T005 Update Runner architecture and Build status with behavior and limits.
- [x] T006 Run disk and queued container integration tests, synthetic checks and
  visual review of both changed pages.
- [x] T007 Complete artifact and code reviews, converge, and open the PR. Done in PR #102.

## Follow-ups from review

- [ ] T008 [follow-up] needs decision: validate skills and configuration after
  workspace copying, or report omitted symbolic links; the present change omits
  links and does not add a validation mechanism (artifact review round 1,
  claude-agent/sonnet).

# Tasks: Session revocation

## Implementation

- [x] T001 Add single-token ending to StudioStore, fake, adapter and contract
  tests, including other tokens for the same and different people.
- [x] T002 Add authenticated sign-out API and route tests, including invalid tokens.
- [x] T003 Check session validity before each stream message and on idle
  polls. Test sign-out, password change and expiration for both streams,
  including invalidation between two events in a batch, valid sessions, failed
  validation and disconnected clients.
- [x] T004 Add sign-out and closed-stream verification to Studio Web. Clear
  locally on success or 401; retain the session and show an error on network
  or server failure. Test these cases, closed streams and transient failures.
- [x] T005 Update `specs/007-studio/contracts/api.md`, affected Studio Web
  contracts, `docs/status/build.md` and `docs/architecture/studio.md`; the
  maintainer approved the architecture wording.
- [x] T006 Prove critical invariant tests fail without their behavior, then restore.
- [x] T007 Run `bun run check` and `bun run test:integration`.
- [x] T008 Review screenshots of changed site pages.

## Follow-ups from review

- [ ] T009 [follow-up] needs decision: immediate process-local stream closure at
  `specs/044-session-revocation/plan.md`, raised by claude-agent/sonnet (artifact
  review, round 2); optional optimization beyond the required polling.
- [ ] T011 [follow-up] needs decision: deduplicate session checks when many
  streams close together at `apps/studio-web/src/adapters/page/session.ts`,
  raised by claude-agent/sonnet (code review, round 2); optimization outside
  the feature.
- [ ] T012 [follow-up] needs decision: prevent a brief session-ended notice
  before the signed-out notice at `apps/studio-web/src/adapters/page/App.tsx`,
  raised by claude-agent/sonnet (code review, round 2); cosmetic behavior
  outside the feature.

## Phase 2: Convergence

- [x] T010 Make the StudioApi fake end open streams on sign-out and add the
  same stream-revocation contract test for fake and HTTP adapter (FR-003, FR-007).

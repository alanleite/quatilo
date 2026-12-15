# Tasks: Runner external providers

- [x] T001 Extend the AgentSession port and fake for external connection and model discovery.
- [x] T002 Implement the OpenCode HTTP adapter with exact model matching.
- [x] T003 Prepare external models before primary creation and fallback switching, respecting cancellation and timeout.
- [x] T004 Add a distinct, secret-free diagnostic for connection or model discovery failure.
- [x] T005 Add fast tests for success, delay, failure, a hanging call, timeout, cancellation, fallback and unchanged API-key models.
- [x] T006 Prove CI-001 with a mutation, restore the guard, and record evidence.
- [x] T007 Update Status and run fast checks, docs checks and visual review.
- [x] T008 Complete reviews and open a PR without merging; record the full check as a merge gate. Done in PR #62.

## Evidence

- `bun run check:fast`: 2,501 tests passed across 160 files after review fixes.
- Before the review fixes, `bun run check`: 2,982 tests passed across 241 files in 216.4 seconds;
  57 paid requests counted and two interrupted runs uncounted.
- CI-001: bypassing cancellation before a main session exists made the focused
  cancellation test fail because one instruction was sent; restoring the guard
  made all seven external-model tests pass.
- The real external integration HTTP path was not tested in this change; the
  planned proof is a real Quatilo Prod round after merge.

# Tasks: Opt-in GitHub App commit signing

## Phase 1: Setup

- [x] T001 Compare GitHub's signing paths in an isolated live repository; specify and plan the detached REST path.

## Phase 2: Implement and prove

- [x] T002 Validate the service flag and carry it through normal Runner prepare and publish. Prove unsigned and read-only compatibility and rejection without App credentials.
- [x] T003 Reuse the local staged Git commit and sign a detached, equivalent commit. Verify bytes, modes, tree, ordered parents, verification and fetch; leave branch publication to the existing lease. Prove wrong tree or parents, unsigned response, refused fetch, and non-fast-forward replacement fail closed.
- [x] T004 Using the fake and Git-backed stand-in, prove the candidate alone is published, cancellation stops an unissued push, a lost successful push reply is reconciled by observing the head, and a concurrent move is refused. Verify every candidate before the first push; prove a second candidate refusal leaves both branches untouched, while a later push failure keeps an earlier successful push. No unsigned fallback or blind repeated write.
- [x] T005 Update Product, Architecture, Build status and existing workspace and Runner repository contracts.

## Phase 3: Converge

- [x] T006 Prove CI-001's test fails if verification is bypassed: the `unsigned` integration case returned `committed` with the verification guard removed; restore the guard.

## Dependencies & Execution Order

T002 carries the policy into T003; T004 follows with branch and failure evidence. T005 documents the resulting interface; T006 closes verification.

## Follow-ups from review

- [x] T007 Approved by the lead after code review round 1 (raised by `claude-agent/sonnet`): the Git adapter integration proves that HTTP 401, 403, 404, 422, 500 and 503 from the signing API each fail without publishing, leave the artifact branch and its open pull request untouched, report the status, and invalidate the App token only on 401. Removing the 401 invalidation makes its case fail.

# Tasks: Execution files

- [x] T001 Record the approved architecture and update the session contract and Build status.
- [x] T002 Retain completed output references on the matching step start and rebuild them into subsequent session requests (FR-001–FR-005).
- [x] T003 Add fast tests for forward steps, send-back, failed and stale results, and independent runs (FR-001–FR-006; CI-001).
- [x] T004 Prove CI-001 by mutation, run checks and visually review changed site pages.
- [x] T005 Run the requested one code review, address high findings, and open a PR without merging.

CI-001 mutation: injecting another run's file into the new run's request makes the isolation test fail; restoring the dispatch makes it pass.

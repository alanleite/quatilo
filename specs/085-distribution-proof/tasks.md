# Tasks: Distribution proof

- [x] T001 Reproduce the publication failure in a publisher test; make release
  reads and writes use the verified draft identity; keep resume and refusal cases.
- [x] T002 Add the first-parent predecessor selection and Linux upgrade proof to
  the release workflow; cover selection and failure paths, including workflow
  gating. Use the predecessor and candidate Linux bundles with disposable
  systemd user services, Docker, and the pinned session image.
- [x] T003 Wire `--preview-host` through installation and configuration; test
  valid installation, omissions, invalid addresses, preservation of credentials
  and the preview address across other operations, and live private-IP traffic.
- [x] T004 Verify and document the incident-only draft cleanup, update the
  affected docs, run checks and focused integration, and review changed pages.

## Follow-ups from review

- [ ] T005 [follow-up] needs decision: whether to add independent predecessor discovery if GitHub serves a stale publication listing after the queue at `.github/workflows/release.yml:77`, raised by `claude-agent/sonnet` (code review, round 1); no such miss was observed after publication with the revalidated collection.

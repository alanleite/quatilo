# Tasks: One Quatilo binary

## Packaging

- [x] T001 Expose the five app entry functions and schema command while preserving
  single-process source behavior. Test the compiled `scripts/release-entry.ts`
  routing, including missing or invalid commands, exit codes and flag forwarding
  (FR-001).
- [x] T002 Build both assets and one executable. In the build regression check,
  require the seven manifest paths and all six executable shell launchers to
  `exec` the sibling binary with the original arguments (FR-001, FR-003).

## Managed services

- [x] T003 Parse and test the dashboard port for `install`, including collisions.
  Render `serve dashboard` and direct commands for the other new units, add a
  dashboard probe, and verify new and old definitions (FR-002, FR-003).
- [x] T004 After T001–T003, extend the disposable install test on launchd and systemd
  for the one-binary service set, loopback bind, and dashboard reads under its
  installed account. Upgrade that installation and verify retained service
  definitions and dashboard health, and recovery after a failure (FR-002, FR-003).

## Proof and docs

- [x] T005 Exercise the installed predecessor's CLI in the Linux release gate;
  verify sign-in and healthy services. Break the schema launcher's candidate
  preparation and confirm the gate fails after recovery and a working predecessor
  sign-in (FR-003, FR-004).
- [x] T006 Measure both archives. Update the current design and install options
  in Distribution, clarify the dashboard's developer and installed doc scope
  in both applicable `AGENTS.md` files, and record the proofs and compatibility in How we work
  and Status. Verify the loopback test fails with the rule broken and run
  focused integration, synthetic checks and visual review (FR-002, FR-005).

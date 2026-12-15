# Quickstart: Studio work and execution views

1. Run targeted domain tests and `bun run test apps/studio-web/test/integration/page.test.tsx`; verify actionable steps, refused reads, stale actions, complete and partial activity, late endings and safe links.
2. Run `bun run check` with the Runner's disposable test credentials and image as `docs/contributing/how-we-work.md` describes; record its result and timings. Do not point the tests at staging or Prod.
3. Use the standalone page and its relay in the disposable browser pool as `docs/contributing/how-we-work.md` describes. Capture Home, change and execution in light and dark themes at widths 1440 and 390, keeping the captures outside the repository; use the Quatilo Prod flow and navigation fixture, review each capture against the approved mockups and label activity and state as synthetic. Capture a mismatched navigation separately.
4. Confirm that absent failure reasons, individual checks, model reviewer identities and GitHub approvals are not presented as facts; list them as follow-ups in the pull request.

`quatilo up` passes its workspace to the web app. If that folder contains
`studio-navigation.json`, the server uses it in place of the bundled default.
The proposed configuration for Quatilo Prod is
`apps/studio-web/test/fixtures/quatilo-prod/studio-navigation.json`; it is a
fixture, not an edit to the running workspace. Restart the web server after
changing the file.

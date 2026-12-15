# Tasks: Studio dark appearance

## Implementation

- [x] T001 Run `/speckit.analyze` and resolve in-scope findings before implementation.
- [x] T001A Record maintainer approval of the implementation plan before implementation.
- [x] T002 Set the existing `UiRoot` theme to dark in `apps/studio-web/src/adapters/page/App.tsx`.
- [x] T003 Add deterministic root-theme and dark contrast checks in Studio web tests and a responsive geometry check for the disposable browser; correct only failing in-scope colors in existing style files.
- [x] T004 Update any documentation made outdated, including `docs/status/build.md`.
- [x] T005 Inventory every affected screen, run focused tests and review desktop and mobile screenshots of each using the disposable browser pool with the Studio `/standalone` page and relay.
- [x] T006 Run `/speckit.converge` and `bun run check`, then the required two-model code review.
- [x] T007 Create a PR with check timings, screenshots and review findings; do not merge. Done in PR #51.

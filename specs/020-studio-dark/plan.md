# Implementation Plan: Studio dark appearance

**Git Branch**: `020-studio-dark` | **Feature Directory**: `specs/020-studio-dark` | **Date**: 2026-12-08 | **Spec**: [spec.md](spec.md)

**Maintainer approval**: Alan selected “Aprovar e implementar” for this plan on 2026-12-09: use the existing dark theme in `UiRoot`, adjust only insufficient contrast, and verify desktop and mobile without adding selection, persistence, layout, or behavior changes.

## Summary

Select the existing dark palette in the shared Studio web root, including sign-in. Preserve the existing layout and controls. Correct existing dark token or hard-coded color contrast only where necessary.

## Technical Context

- TypeScript, React, Bun and existing Studio styles; no new dependency.
- `apps/studio-web/src/adapters/page/App.tsx` defines `UiRoot`, shared by signed-in and sign-in screens.
- `apps/studio-web/src/adapters/page/styles/tokens.css` already defines `.cz-ui[data-theme="dark"]`; `styles/cycle.css` has a hard-coded coming-stage border to check.
- Adapter rendering tests are in `apps/studio-web/test/integration/page.test.tsx`; contrast checks exercise the effective rendered pairs, thresholds and disabled-state treatment in SC-002 and FR-003.
- No new domain decisions, application use cases, ports, adapters or data storage are needed.
- No critical invariants are introduced. Browser screenshots use disposable browsers and synthetic data, without staging.
- `bun run check` remains the full gate, with its existing Docker and test credential prerequisites.

## Constitution Check

I–III and V–VIII: pass, existing product behavior and boundaries remain unchanged. IV: deterministic UI and color checks cover the feature and do not assert production metrics. No new technology, production effect, or agent permission is introduced.

## Design

Set `UiRoot` to the existing `dark` theme. Keep all colors on the current design tokens; update an existing color only when a named contrast pair fails. Keep both palettes in place; no toggle, persistence, or system theme. Update Status if the change makes it outdated.

## Verification

Render sign-in and signed-in root with real components; assert dark theme. Verify SC-002 color pairs and FR-003 thresholds deterministically; check existing responsive breakpoints and UI behavior. Inventory every affected screen and review screenshots of each in desktop and mobile disposable browsers. Run focused UI tests, full checks and required model reviews. PR follows only after convergence and full check.

## Complexity Tracking

None.

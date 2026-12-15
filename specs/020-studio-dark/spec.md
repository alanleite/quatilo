# Feature Specification: Studio dark appearance

**Feature Directory**: `specs/020-studio-dark`

**Created**: 2026-12-08

**Status**: Implemented

**Input**: Make the current Studio app dark by default, with the smallest change.

## User Scenarios & Testing

### User Story 1 - Use Studio in dark colors (Priority: P1)

A person opens Studio and works through its existing screens in a legible dark appearance without changing any setting.

**Why this priority**: The requested variation must be effective on the real app, not a preview.

**Independent Test**: Render the app and check that its root selects the existing dark palette; inspect representative desktop and mobile screens.

**Acceptance Scenarios**:

1. **Given** a person opens the app, **When** a screen is displayed, **Then** the dark appearance is the default, including before sign-in.
2. **Given** a person uses the app, **When** they navigate or react to a step, **Then** existing layouts, content, controls, and behavior are unchanged and text and controls remain legible.

### Edge Cases

- Loading, error, disabled, focus, and empty states must remain legible in the dark appearance.
- Mobile layouts retain their existing responsive behavior.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST display its existing interface with dark colors by default on all screens.
- **FR-002**: Studio MUST preserve its current layout, typography, components, content, and interaction behavior.
- **FR-003**: Dark text and status labels MUST meet WCAG 2.2 contrast of 4.5:1 for normal text and 3:1 for large text. Visible enabled control boundaries and focus indicators MUST meet 3:1 against adjacent colors. Disabled controls remain distinguishable by their existing disabled styling; inactive controls are exempt from WCAG contrast thresholds.
- **FR-004**: The default appearance MUST NOT depend on the operating system or a stored preference.

### Key Entities

None.

## Out of Scope

- Theme toggle, theme persistence, theme selection, and operating-system theme detection.
- New functionality or dependencies.

## Deployment Context

The Studio web app is the reference client of the Studio API, running on a company's machine and reachable by its people.

## Critical Invariants

None: this change only selects and, if necessary, corrects visual styling; it changes no data or authorization behavior.

## Success Criteria

### Measurable Outcomes

- **SC-001**: A deterministic UI test verifies that the rendered app selects dark styling on sign-in and signed-in screens.
- **SC-002**: A deterministic check inventories enabled control types and verifies effective contrast for the dark palette's ink, text, muted text, accent links, input text and status labels against their rendered surfaces, enabled control boundaries and focus indicators against adjacent surfaces, and primary button text against its background. Composite transparent colors before calculating contrast.
- **SC-003**: Existing UI behavior tests pass; deterministic browser assertions check representative desktop and mobile responsive layout against the existing layout, and screenshots of every affected screen are reviewed on desktop and mobile.

## Assumptions

- The existing dark palette is the starting point; only changes needed for legibility and contrast are in scope.
- The request to implement dark by default approves replacing the current light default, not retaining a selectable light mode.

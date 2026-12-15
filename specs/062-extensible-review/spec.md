# Feature Specification: Extensible Fields and Visual Review

**Feature Directory**: `specs/062-extensible-review`

**Created**: 2026-12-14

**Status**: Implemented

**Input**: Deliver the approved [Studio design](../../docs/architecture/studio.md#the-catalog) in the Pilot.

## User Scenarios & Testing

### User Story 1 - Define a structured field (Priority: P1)

A company's harness engineer configures a field that has a structured value. The app shows the component the company implements, and Studio decides whether a value fits the catalog's rules without needing code for that component.

**Why this priority**: The next field should be a workspace and app change.

**Independent Test**: Define a component Studio has never seen, record AI output, and save an input on the version it opened.

**Acceptance Scenarios**:

1. **Given** a component whose catalog entry declares the required properties of an object, **when** AI supplies or a person saves matching and nonmatching values, **then** only matching values are recorded and the valid values keep their shape.
2. **Given** an already recorded version, **when** its catalog schema changes or the component is removed, **then** the version is still readable and its own rules still govern its inputs.

### User Story 2 - Discuss a place on a version (Priority: P1)

A person comments on a place a field shows. A colleague can read the comment and see that place on the same version.

**Why this priority**: The discussion must remain tied to the evidence people saw.

**Independent Test**: Post anchored and ordinary comments to one open version, then read current and historical comments and the revision request.

**Acceptance Scenarios**:

1. **Given** a signed-in person viewing an open version, **when** they comment with an anchor and an optional file reference valid for that version, **then** Studio returns the anchor with its comment and carries it into the revision history.
2. **Given** an anchor over the limit, a file from a different version, a missing field or a stale version, **when** the person tries to comment, **then** Studio refuses without writing a comment.

### User Story 3 - Review a static HTML mockup (Priority: P1)

A product person opens a mockup on a version in Studio Web and marks a position to explain feedback. The HTML cannot act on their behalf or load outside resources.

**Why this priority**: It gives Pilot participants a first visual review using the generic contract.

**Independent Test**: Open a version with a static HTML preview, add and reopen a positioned comment, and read it with an ordinary comment after the next version opens.

**Acceptance Scenarios**:

1. **Given** a version that names a rendered HTML file, **when** a person picks a point and posts text, **then** the text and pin return at that point on reload; a plain comment appears in the same field without a pin.
2. **Given** an earlier version with a comment, **when** the person opens it in history, **then** it shows its own HTML and pins without allowing a write; a missing file or unsupported anchor leaves the text visible.
3. **Given** an HTML file with scripts, outside resources or active controls, **when** a person opens it, **then** the mockup renders in isolation without executing scripts, requesting outside resources or navigating.

### Edge Cases

- Empty optional fields stay empty, and null still clears an input. Neither zero nor false counts as missing.
- Unsupported or invalid schemas fail configuration instead of weakening validation.
- A field with an unavailable renderer remains readable as data. A malformed or unknown anchor still has readable comment text.
- Later versions never inherit pins, even if they reuse the same file path.

## Requirements

### Functional Requirements

- **FR-001**: Studio MUST validate AI output and people's JSON input values against catalog-defined schemas when supplied, reject invalid or unsupported schemas, and preserve the behavior of catalog entries that use simple value types.
- **FR-002**: Studio MUST keep value-validation rules with the recorded version, including a version opened without AI. Validation MUST remain self-contained and MUST NOT fetch remote schemas.
- **FR-003**: Studio MUST accept an optional anchor containing an opaque object of up to 4 KiB of serialized UTF-8 and an optional file reference, and store and return the same JSON data with the comment. Ordinary comments and older records MUST remain readable. Revision history MUST include anchored comments.
- **FR-004**: Studio MUST accept comment writes only on a writable current version and an existing field. An optional file reference MUST identify a file of that exact version. Refusals MUST leave the record untouched.
- **FR-005**: Studio Web MUST preview the selected version's HTML via Studio's authenticated version-file API. The preview MUST isolate that HTML from the app, never expose credentials and block scripts, external resources, forms and navigation.
- **FR-006**: Studio Web MUST let a reviewing person mark a point and post a comment through the same API, show pins with their comment on reread and in history, and preserve ordinary or unresolvable comments in the list. Picking a point MUST NOT submit a comment by itself.
- **FR-007**: A new field or reviewer within the available value and file contracts MUST need only a catalog entry and a client component. Studio Web MUST allow components to supply structured input values without a component-specific change to its common draft and save flow.

### Key Entities

- **Recorded field**: A version's component name, props, validation rules and any AI-written value.
- **Comment**: Immutable text with an author and the exact version and field, optionally including an anchor and a version-file reference.
- **Mockup field**: A read-only field referencing a static HTML file from its own version.

## Out of Scope

- A 3D viewer, executable prototypes, external assets and carrying pins to a later version.
- Artifact library attachment or selection, new approval rules, generic canvas and dynamic renderer loading.
- A new mandatory step in the example flows.

## Deployment Context

- The self-hosted Pilot, used by signed-in colleagues. HTML produced by rounds is untrusted. Studio owns the record and permissions; Studio Web is an optional API client.

## Critical Invariants

- **CI-001**: A change to the catalog cannot change validation of a recorded version (FR-002).
- **CI-002**: A comment cannot point to a file outside the exact version being reviewed (FR-004).
- **CI-003**: A mockup cannot execute its content or contact the app or outside resources (FR-005).

## Success Criteria

### Measurable Outcomes

- **SC-001**: A catalog-only custom value can be exercised through Studio on both person and AI paths; an invalid value is refused and new catalog rules do not apply retroactively.
- **SC-002**: An anchored and ordinary comment round-trip, a 4 KiB anchor fits, and oversize, stale or mismatched writes leave the comment list unchanged.
- **SC-003**: A reviewer pins and submits a comment, then sees the same pin and text on reload and in matching history; an ordinary or invalid pin remains readable in the list.
- **SC-004**: An automated browser check observes static content rendering and no mockup script execution or external resource requests.

## Assumptions

- Each mockup field refers to one HTML viewport. Authors can use multiple fields for multiple screens.
- The static viewer uses a fixed preview viewport so a saved position stays put as the app's window changes. Content beyond that viewport is not reviewable.

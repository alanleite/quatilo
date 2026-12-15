# Implementation Plan: [FEATURE]

**Git Branch**: [actual current branch] | **Feature Directory**: `specs/[###-feature-name]` | **Date**: [DATE] | **Spec**: [link]

**Input**: Feature specification from `/specs/[###-feature-name]/spec.md`

**Note**: This template is filled in by the `/speckit.plan` command; its definition describes the execution workflow.

## Summary

[Extract from feature spec: primary requirement + technical approach from research]

## Technical Context

<!--
  ACTION REQUIRED: Replace the content in this section with the technical details
  for the project. The structure here is presented in advisory capacity to guide
  the iteration process.
-->

**Language/Version**: TypeScript and Bun (see `docs/architecture/decisions.md`)

**Primary Dependencies**: [existing dependencies or NEEDS CLARIFICATION]

**Storage**: [if applicable, e.g., PostgreSQL, CoreData, files or N/A]

**Testing**: Bun fast tests for the domain and the use cases, with the in-memory fakes; integration tests only for adapters, each port's contract suite against real infrastructure (see `docs/architecture/code.md`); deterministic scripts, and `bun run check`

**Critical invariants**: [For each CI-### in the spec, the test that guards it and how the proof shows that test fails without the behavior, or "None"]

**Target Platform**: [e.g., Linux server, iOS 15+, WASM or NEEDS CLARIFICATION]

**Project Type**: [e.g., library/cli/web-service/mobile-app/compiler/desktop-app or NEEDS CLARIFICATION]

**Performance Goals**: [domain-specific, e.g., 1000 req/s, 10k lines/sec, 60 fps or NEEDS CLARIFICATION]

**Constraints**: [domain-specific, e.g., <200ms p95, <100MB memory, offline-capable or NEEDS CLARIFICATION]

**Scale/Scope**: [domain-specific, e.g., 10k users, 1M LOC, 50 screens or NEEDS CLARIFICATION]

## Constitution Check

Gate: must pass before Phase 0 research. Re-check after Phase 1 design.

For each principle, record pass, not applicable with rationale, or violation with justification in Complexity Tracking. Re-check after design:

- I. Platform, Not Methodology
- II. AI Builds, People Decide
- III. Only Approved Work Runs
- IV. Deterministic Validation; Unknown Is Not Success: preserve product metrics for company
  specs where applicable; verify Quatilo acceptance criteria with deterministic tests or scripts
  without requiring production metrics in Quatilo's spec
- V. Safe Effects in Production
- VI. Isolated, Least-Access Agent Sessions
- VII. Open, Vendor-Neutral and API-First
- VIII. Evidence Over Claims
- IX. Simplicity and Small Steps

Name the owning component for every behavior, follow `docs/architecture/decisions.md` and the code layout in `docs/architecture/code.md`, and identify evidence and failure-path tests. New cross-cutting technology requires a decision first.

## Project Structure

### Documentation (this feature)

```text
specs/[###-feature]/
├── plan.md              # This file (/speckit.plan command output)
├── research.md          # Phase 0 output (/speckit.plan command)
├── data-model.md        # Phase 1 output (/speckit.plan command)
├── quickstart.md        # Phase 1 output (/speckit.plan command)
├── contracts/           # Phase 1 output (/speckit.plan command)
└── tasks.md             # Phase 2 output (/speckit.tasks command - NOT created by /speckit.plan)
```

### Source Code (repository root)

<!--
  ACTION REQUIRED: This is the repository's Bun workspace. Keep only the
  workspaces this feature touches and list the real files it adds or changes.
  Components live in apps/, and packages/ holds only what crosses components,
  such as the versioned contracts. Every workspace follows the layout in
  docs/architecture/code.md; keep only the folders the feature needs.
-->

```text
apps/
└── [component]/         # studio, orchestrator or runner
    ├── src/
    │   ├── domain/      # pure decisions: data in, new state and effects out
    │   ├── app/         # use cases: call the domain, perform effects through ports
    │   ├── adapters/    # real implementations of ports (PostgreSQL, disk, Docker, HTTP, clock, AI)
    │   ├── testing/     # [port].fake.ts and [port].contract.ts for each port
    │   ├── ports.ts     # port types only, each a record of functions
    │   └── main.ts      # composition point: builds adapters, passes them to use cases
    ├── sql/             # the component's tables, when it has any
    └── test/            # fast tests; [port].contract.test.ts runs the suite on the fake
        └── integration/ # [port].contract.test.ts runs the suite on the real adapter

packages/
└── contracts/           # versioned event contracts
    ├── src/             # same layout; index.ts is the public entry, main.ts the export command
    ├── schemas/         # generated, committed
    └── test/

scripts/                 # repository scripts and their tests, outside the layout
docs/                    # site pages
```

**Ports**: [For each port the feature adds or changes: its type in `src/ports.ts`, the real
adapter in `src/adapters/`, the fake and contract suite in `src/testing/`, and the two contract
tests, or "None"]

**Structure Decision**: [Document the selected structure and reference the real
directories captured above]

## Complexity Tracking

Fill only if the Constitution Check has violations that must be justified.

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| [e.g., 4th project] | [current need] | [why 3 projects insufficient] |
| [e.g., new cross-cutting dependency] | [specific problem] | [why the decided stack is insufficient] |

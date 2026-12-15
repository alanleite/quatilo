---

description: "Task list for the event contracts feature"
---

# Tasks: Event Contracts

**Input**: Design documents from `specs/001-event-contracts/`

**Prerequisites**: plan.md, spec.md, research.md, data-model.md, contracts/public-api.md, quickstart.md

**Tests**: Tests are required for real behavior and relevant failure paths. Use `bun test`. This feature has only fast tests, and none needs infrastructure, so there is no `integration` directory. Fast tests run with `bun run test:fast`; the full suite runs with `bun run test`. `bun run contracts:check` and `bun run check` are the deterministic gates.

**Organization**: Tasks are grouped by user story so each story can be implemented and tested on its own.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (US1 to US4)
- File paths are given in each description

## Path Conventions

- Contracts live in `packages/contracts/` (`src/`, `test/`, `scripts/`, `schemas/`)
- Check wiring lives in the root `package.json` and `scripts/check.ts`
- The glossary lives in `docs/product/concepts.md`; the list of checks lives in `docs/contributing/how-we-work.md`

---

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Dependencies and tool configuration for the package

- [X] T001 Add `zod` `4.6.7` to `dependencies` and `@types/bun` `1.4.5` to `devDependencies`, both exact versions, in `packages/contracts/package.json`, map the package root to the entry point with `"exports": { ".": "./src/index.ts" }` (contracts/public-api.md), then run `bun install` to update `bun.lock` (research.md R1, R3)
- [X] T002 [P] Make `packages/contracts/tsconfig.json` include `src/**/*.ts`, `test/**/*.ts` and `scripts/**/*.ts`, with Bun types available (research.md R3)
- [X] T003 [P] Confirm that `bun x biome format --stdin-file-path=packages/contracts/schemas/probe.json`, run from the repository root, formats JSON read from stdin with `biome.json` applied. The export depends on it (research.md R9).

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Envelope, refusal and registry building blocks that every story uses

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

- [X] T004 [P] Implement the closed sets and the envelope field schemas in `packages/contracts/src/envelope.ts`, with no `refine` or `transform` (research.md R2, R4):
  - Closed sets: producers and actor kinds.
  - Field schemas for data-model.md Envelope.order, Envelope.id, Envelope.type, Envelope.version, Envelope.time, Envelope.producer, Envelope.actor, Envelope.actor.kind, Envelope.actor.id, Envelope.artifact, Envelope.artifactVersion, Envelope.flowRun, Envelope.causedBy and Envelope.payload.
  - Builders for the written and read strict forms, from a type's owner, actor kinds and required fields (research.md R5).
- [X] T005 [P] Implement the `Refusal` and `RefusalCategory` types in `packages/contracts/src/refusal.ts`, plus a mapper from Zod issues to `{ path, message }` that expands unknown keys into one issue per key (data-model.md Refusal.category, Refusal.id, Refusal.type, Refusal.version, Refusal.issues, Refusal.conversion)
- [X] T006 Implement `defineEventType` and the definition types in `packages/contracts/src/define.ts` (data-model.md Event type.type, Event type.kind, Event type.owner, Event type.envelope.requires, Event type.envelope.actorKinds, Event type.versions, Event type.converters); depends on T004
- [X] T007 Implement `createRegistry` in `packages/contracts/src/registry.ts`, keyed by a `Map` so only registered names are found. It throws an error naming the type and version when versions are not contiguous from 1, when a version below the current one has no converter, or when a type is duplicated (data-model.md Event type.versions, Event type.converters; research.md R7). Depends on T006.
- [X] T008 [P] Add valid-event builders for `plan.approved` and `session.run` (written and read forms) to `packages/contracts/test/fixtures.ts` as plain objects, with no dependency on the type definitions, so tests can override or delete one field at a time

**Checkpoint**: Building blocks ready; user stories can start

---

## Phase 3: User Story 1 - Validate an event against one shared contract (Priority: P1) 🎯 MVP

**Goal**: `readEvent` and `validateEventForWrite` accept valid `plan.approved` and `session.run` v1 events and refuse everything else with exactly one of the four categories.

**Independent Test**: `bun test packages/contracts/test/read.test.ts packages/contracts/test/write.test.ts`

### Tests for User Story 1

> **NOTE: Write these tests FIRST, and make sure they FAIL before implementation**

- [X] T009 [P] [US1] Write `packages/contracts/test/read.test.ts` for US1 scenarios 1 to 9 and the read half of scenario 10, as listed in plan.md (Acceptance Mapping). Each test asserts the exact `category`, the issue `path`, and the refusal's `id`, `type` and `version` as defined in data-model.md (Refusal.id, Refusal.type, Refusal.version). The edge cases are included:
  - type differing only in case or with a trailing space;
  - version `0`, `-1`, `1.5` and `"1"`;
  - a version above the current one;
  - time without a zone or an impossible date;
  - an extra top-level key or an extra `actor` key;
  - a wrong owner;
  - a non-person approver;
  - a missing required `artifact`, `artifactVersion` or `flowRun`;
  - `order` missing or not a positive integer;
  - an `actor.kind` outside the closed set, a `producer` outside the closed set, and an `id` that is not a UUID;
  - `null`, `undefined`, an array, a number and a string as the whole input, each refused as `invalid-envelope` without throwing.
  - a missing `payload`, and a `payload` that is `null`, an array or a string, each refused as `invalid-payload` on `payload`;
  - `"constructor"`, `"__proto__"` and `"toString"` as the type, each refused as `unknown-type`.
- [X] T010 [P] [US1] Write `packages/contracts/test/write.test.ts`: a valid written event of each type is accepted, and an event carrying `order` is refused as `invalid-envelope` on `order` (US1 scenario 10, write half)

### Implementation for User Story 1

- [X] T011 [P] [US1] Define `plan.approved` in `packages/contracts/src/types/plan-approved.ts` as a fact owned by `studio`, requiring `artifact` and `artifactVersion`, actor kinds `person` only, and v1 with an empty strict payload (data-model.md, row `plan.approved` of Registered production types; research.md R8)
- [X] T012 [P] [US1] Define `session.run` in `packages/contracts/src/types/session-run.ts` as work owned by `orchestrator`, requiring `flowRun`, all actor kinds, and v1 with the strict payload `{ instructions: non-empty string }` (data-model.md, row `session.run` of Registered production types; research.md R8)
- [X] T013 [US1] Implement validation steps 1 to 6 from research.md R6 in `packages/contracts/src/validate.ts`, looking types and versions up only through the registry's `Map`, as `readEvent(registry, input)` and `validateEventForWrite(registry, input)`. Neither ever throws. Depends on T004, T005 and T007.
- [X] T014 [US1] Build the production registry in `packages/contracts/src/production.ts` and expose the public entry in `packages/contracts/src/index.ts`: `readEvent`, `validateEventForWrite`, `eventTypes`, `CurrentEvent`, `WrittenEvent`, `Refusal`, `RefusalCategory`, `Producer`, `ActorKind` and `EventKind`, bound to the production registry (contracts/public-api.md). Depends on T011, T012 and T013.

**Checkpoint**: US1 tests pass; the package validates both production types

---

## Phase 4: User Story 2 - Read an older version as the current one (Priority: P2)

**Goal**: Older versions are converted step by step to the current one and revalidated; only the current version can be written; a missing converter is caught.

**Independent Test**: `bun test packages/contracts/test/conversion.test.ts packages/contracts/test/write.test.ts`

### Tests for User Story 2

- [X] T015 [P] [US2] Define a test-only type with versions 1, 2 and 3 and converters from 1 to 2 and from 2 to 3 in `packages/contracts/test/test-type.ts`, outside `src/` so it can never reach the production registry (FR-013)
- [X] T016 [US2] Write `packages/contracts/test/conversion.test.ts`, depending on T015:
  - US2 scenario 1: v1 and v2 are read as v3, with every envelope field except `version` unchanged, including `order` and the optional fields present in the fixture.
  - US2 scenario 2: v3 is read unchanged.
  - US2 scenario 3: a converter that returns an invalid payload for the next version, and one that throws, are both refused as `invalid-payload` with `conversion: { from, to }`, and the call does not throw. One case has a 1→2 converter whose output is an invalid v2 that the 2→3 converter would turn into a valid v3; it must be refused with `conversion: { from: 1, to: 2 }`.
  - US2 scenario 4 and SC-005: removing each converter in turn, or leaving a version gap, makes `createRegistry` throw naming the type and version.
  - US2 scenario 6: `eventTypes` excludes the test-only type, and the production `readEvent` refuses it as `unknown-type`.
- [X] T017 [US2] Add the case for US2 scenario 5 to `packages/contracts/test/write.test.ts`: writing test-only v1 is refused as `invalid-envelope` on `version`

### Implementation for User Story 2

- [X] T018 [US2] Add to `packages/contracts/src/validate.ts`, depending on T013 (research.md R6):
  - Step 7 of `readEvent`: apply the converters one step at a time, validate each output against the next version's payload schema, carry every other envelope field over unchanged, and catch throwing converters.
  - The current-version-only rule of `validateEventForWrite`, checked right after the version is found registered and before the envelope and payload.

**Checkpoint**: US1 and US2 tests pass

---

## Phase 5: User Story 3 - Exported schemas that never drift (Priority: P3)

**Goal**: One deterministic JSON Schema file per production type and version, and a check in `bun run check` that names every changed, missing or extra file.

**Independent Test**: `bun test packages/contracts/test/export.test.ts scripts/check.test.ts && bun run contracts:check`

### Tests for User Story 3

- [X] T019 [P] [US3] Write `packages/contracts/test/export.test.ts`, using temporary directories only:
  - US3 scenario 1 and SC-003: exporting twice gives byte-identical files, and the set holds exactly `plan.approved.v1.json` and `session.run.v1.json` (SC-006).
  - FR-015: formatting each exported file again with the repository's Biome leaves it unchanged.
  - FR-015: each exported file parses as JSON with `$schema` draft 2020-12, the title `<type> v<version>`, `additionalProperties: false`, the envelope's required keys for its type and the payload's keys.
  - The export leaves a file whose name does not match `<type>.v<number>.json` in place, and `--check` reports it as extra.
  - US3 scenarios 2 to 4: the script with `--check` exits 1 and names a changed, a deleted and an extra file.
  - SC-004: a registry whose `plan.approved` v1 payload gained a field reports `changed: plan.approved.v1.json`.
  - US3 scenario 6: re-exporting after a change makes `--check` pass.
- [X] T020 [P] [US3] Write `scripts/check.test.ts`: `checksFor(false)` and `checksFor(true)` both include `contracts:check` (US3 scenario 5)

### Implementation for User Story 3

- [X] T021 [US3] Implement `renderSchemas(registry)` and `compareSchemas(expected, dir)` in `packages/contracts/src/export.ts`: read form per type and version, `z.toJSONSchema` with draft 2020-12, title `<type> v<version>`, `JSON.stringify` with two spaces passed through the repository's Biome with the committed file path as virtual path, failing with Biome's message on error, sorted file names (data-model.md Exported schema file.file name, Exported schema file.content, Exported schema file.set; research.md R9)
- [X] T022 [US3] Implement the command in `packages/contracts/scripts/export-schemas.ts` with `--check` and `--dir`. Export mode writes the files and removes only stale files named `<type>.v<number>.json`. Check mode prints `changed:`, `missing:` and `extra:` lines plus the fix command, and exits 1 on any difference (contracts/public-api.md, Export command). Depends on T021.
- [X] T023 [US3] Add `contracts:export` and `contracts:check` to the root `package.json`
- [X] T024 [US3] Extract `checksFor(fast)` over the registry of checks in `scripts/check.ts`, guarded by `import.meta.main`, and add `contracts:check` to both the full and fast lists (research.md R10). Depends on T023.
- [X] T025 [US3] Run `bun run contracts:export` to create `packages/contracts/schemas/plan.approved.v1.json` and `packages/contracts/schemas/session.run.v1.json`, then confirm that `bun run contracts:check` and `bun run format:check` both exit 0. Depends on T022 and T023.

**Checkpoint**: US1 to US3 pass; `bun run check:fast` includes the drift check

---

## Phase 6: User Story 4 - One vocabulary for events (Priority: P4)

**Goal**: `docs/product/concepts.md` defines event, fact, work item, envelope and actor, consistent with `docs/architecture/communication.md`, and `docs/contributing/how-we-work.md` lists the contracts drift check.

**Independent Test**: `bun test packages/contracts/test/glossary.test.ts && bun run docs:check`, plus the manual screenshot of `/concepts`

### Tests for User Story 4

- [X] T026 [P] [US4] Write `packages/contracts/test/glossary.test.ts`: `docs/product/concepts.md` contains the bold terms **Event**, **Fact**, **Work item**, **Envelope** and **Actor**, each followed by a non-empty definition (SC-007), and the "One command" paragraph of `docs/contributing/how-we-work.md` names the contracts drift check (FR-020)

### Implementation for User Story 4

- [X] T027 [US4] Add a `## Communication` section to `docs/product/concepts.md` with the five definitions, worded from `docs/architecture/communication.md` (research.md R11)

- [X] T028 [P] [US4] Add the contracts drift check to the list of what `bun run check` runs in "One command" in `docs/contributing/how-we-work.md` (FR-020; research.md R11)

**Checkpoint**: All four stories pass

---

## Phase 7: Polish & Cross-Cutting Concerns

**Purpose**: Package guidance and final evidence

- [X] T029 [P] Add to `packages/contracts/AGENTS.md`: run `bun run contracts:export` after changing a schema, and never edit `schemas/` by hand
- [X] T030 Run quickstart.md steps 1 to 3, including the manual drift demonstration, and record the output for the pull request
- [X] T031 Run `bun run docs:check`, take screenshots of `/product/concepts.html` and `/contributing/how-we-work.html`, review them, and compare each new definition with `docs/architecture/communication.md`; this step is manual, so record it as such (quickstart.md step 5)
- [X] T032 Run `bun run check` and record the deterministic verification and failure-path evidence for the pull request

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: none
- **Foundational (Phase 2)**: depends on Setup; blocks all stories
- **US1 (Phase 3)**: depends on Foundational
- **US2 (Phase 4)**: depends on US1's `validate.ts` (T013)
- **US3 (Phase 5)**: depends on US1's production registry (T014); independent of US2
- **US4 (Phase 6)**: depends only on Setup (for `bun test`); can run in parallel with any story
- **Polish (Phase 7)**: depends on all stories

### Within Each User Story

- Tests are written first and fail before implementation
- Type definitions come before validation, and validation before the public entry
- Story complete before the next priority

### Parallel Opportunities

- T002 and T003 run together after T001
- T026, T027 and T028 touch different files and can run together
- T004, T005 and T008 run together
- T009, T010, T011 and T012 run together
- T019, T020 and T026 can start as soon as their stories' prerequisites are met
- US3 and US4 can run in parallel with US2

---

## Parallel Example: User Story 1

```bash
# Tests together:
Task: "read.test.ts in packages/contracts/test/read.test.ts"
Task: "write.test.ts in packages/contracts/test/write.test.ts"

# Type definitions together:
Task: "plan.approved in packages/contracts/src/types/plan-approved.ts"
Task: "session.run in packages/contracts/src/types/session-run.ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Phase 1 and Phase 2
2. Phase 3 (US1)
3. **Stop and validate**: `bun test packages/contracts`

### Incremental Delivery

1. Setup and Foundational
2. US1: validation of both types
3. US2: conversion
4. US3: export and drift check
5. US4: glossary
6. Polish, `bun run check`, then `/speckit.converge` and the review before the pull request

---

## Notes

- [P] tasks touch different files and have no dependencies on incomplete tasks
- Commit only when authorized
- `packages/contracts/schemas/` is generated: change it only through `bun run contracts:export`

## Follow-ups from review

- [ ] T033 [follow-up] needs decision: `createRegistry` could also refuse a converter for a version that is not below the current one (dead code that never runs) at specs/001-event-contracts/research.md:55, raised by claude-agent/sonnet (artifact review, round 2); FR-012 and FR-014 only require converters to exist, so this is a new registry rule
- [ ] T034 [follow-up] needs decision: the envelope could require `causedBy` to differ from `id` at specs/001-event-contracts/data-model.md:21, raised by claude-agent/sonnet (artifact review, round 2); a new validation rule the spec does not ask for
- [ ] T035 [follow-up] needs decision: guard validation against inputs whose getters or proxies throw at specs/001-event-contracts/contracts/public-api.md:9, raised by claude-agent/sonnet (artifact review, round 2); hardening beyond the deployment context, where inputs are parsed JSON
- [ ] T036 [follow-up] needs decision: the drift check reports every file in `packages/contracts/schemas` as extra, so a stray `.DS_Store` or editor swap file fails `bun run check`; it could ignore names that do not match `<type>.v<number>.json` at packages/contracts/src/export.ts:103, raised by claude-agent/sonnet (code review, round 1); the approved public API (contracts/public-api.md) reports such files as extra, so changing it is a design decision

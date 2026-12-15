---

description: "Task list template for feature implementation"
---

# Tasks: [FEATURE NAME]

**Input**: Design documents from `/specs/[###-feature-name]/`

**Prerequisites**: plan.md (required), spec.md (required for user stories), research.md, data-model.md, contracts/

**Tests**: Tests are required for real behavior and relevant failure paths. Synthetic tests in `test/` cover domain decisions and use cases with the in-memory fakes; integration tests in `test/integration/` cover adapters against real infrastructure (`docs/architecture/code.md`). The synthetic suite runs with `bun run test`; integration runs separately with `bun run test:integration`. Include deterministic verification scripts and `bun run check` as the final gate.

**Organization**: Tasks are grouped by user story to enable independent implementation and testing of each story.

## Format: `[ID] [P?] [Story] Description`

- **[P]**: Can run in parallel (different files, no dependencies)
- **[Story]**: Which user story this task belongs to (e.g., US1, US2, US3)
- Include exact file paths in descriptions

## Path Conventions

- Components live in `apps/studio/`, `apps/orchestrator/` and `apps/runner/`
- Versioned contracts only live in `packages/contracts/`
- Each workspace follows `docs/architecture/code.md`: decisions in `src/domain/`, use cases in `src/app/`, port types in `src/ports.ts`, real adapters in `src/adapters/`, fakes and contract suites in `src/testing/`, composition in `src/main.ts`
- Fast tests live in `test/`; adapter contract tests against real infrastructure live in `test/integration/`
- Replace the sample paths below with paths from plan.md

<!--
  ============================================================================
  IMPORTANT: The tasks below are SAMPLE TASKS for illustration purposes only.

  The /speckit.tasks command MUST replace these with actual tasks based on:
  - User stories from spec.md (with their priorities P1, P2, P3...)
  - Feature requirements from plan.md
  - Entities from data-model.md
  - Endpoints from contracts/

  Tasks MUST be organized by user story so each story can be:
  - Implemented independently
  - Tested independently
  - Delivered as an MVP increment

  DO NOT keep these sample tasks in the generated tasks.md file.
  ============================================================================
-->

## Phase 1: Setup (Shared Infrastructure)

**Purpose**: Project initialization and basic structure

- [ ] T001 Create project structure per implementation plan
- [ ] T002 Confirm the Bun workspace and necessary dependencies
- [ ] T003 [P] Configure linting and formatting tools

---

## Phase 2: Foundational (Blocking Prerequisites)

**Purpose**: Core infrastructure that MUST be complete before ANY user story can be implemented

**⚠️ CRITICAL**: No user story work can begin until this phase is complete

Examples of foundational tasks (adjust based on your project):

- [ ] T004 Set up the database schema
- [ ] T005 [P] Implement authentication/authorization framework
- [ ] T006 [P] Setup API routing and middleware structure
- [ ] T007 Create the shared domain types that all stories depend on in `src/domain/`
- [ ] T008 Define the shared refusal values and their type guards in `src/domain/`
- [ ] T009 Setup environment configuration management

**Checkpoint**: Foundation ready - user story implementation can now begin in parallel

---

## Phase 3: User Story 1 - [Title] (Priority: P1) 🎯 MVP

**Goal**: [Brief description of what this story delivers]

**Independent Test**: [How to verify this story works on its own]

### Domain for User Story 1

Write each test first and make sure it fails before the code it covers.

- [ ] T010 [P] [US1] Fast test for the [decision] decision, including its refusals, in apps/[component]/test/[decision].test.ts
- [ ] T011 [US1] Implement the [decision] decision, returning new state and effects, in apps/[component]/src/domain/[decision].ts

### Ports for User Story 1

- [ ] T012 [US1] Declare the [Port] port in apps/[component]/src/ports.ts
- [ ] T013 [US1] Write the [port] contract suite in apps/[component]/src/testing/[port].contract.ts
- [ ] T014 [US1] Implement the [port] fake in apps/[component]/src/testing/[port].fake.ts and run the suite on it in apps/[component]/test/[port].contract.test.ts

### Use case and adapters for User Story 1

- [ ] T015 [US1] Fast test for the [use case] use case with the fakes in apps/[component]/test/[use-case].test.ts
- [ ] T016 [US1] Implement the [use case] use case in apps/[component]/src/app/[use-case].ts
- [ ] T017 [US1] Implement the real [port] adapter in apps/[component]/src/adapters/[adapter].ts and run the suite on it in apps/[component]/test/integration/[port].contract.test.ts
- [ ] T018 [US1] Wire the adapter and the use case in apps/[component]/src/main.ts

**Checkpoint**: At this point, User Story 1 should be fully functional and testable independently

---

## Phase 4: User Story 2 - [Title] (Priority: P2)

**Goal**: [Brief description of what this story delivers]

**Independent Test**: [How to verify this story works on its own]

### Tests for User Story 2

- [ ] T019 [P] [US2] Fast test for the [decision] decision in apps/[component]/test/[decision].test.ts
- [ ] T020 [P] [US2] Fast test for the [use case] use case with the fakes in apps/[component]/test/[use-case].test.ts

### Implementation for User Story 2

- [ ] T021 [US2] Implement the [decision] decision in apps/[component]/src/domain/[decision].ts
- [ ] T022 [US2] Implement the [use case] use case in apps/[component]/src/app/[use-case].ts
- [ ] T023 [US2] Wire it in apps/[component]/src/main.ts, reusing the ports of User Story 1

**Checkpoint**: At this point, User Stories 1 AND 2 should both work independently

---

## Phase 5: User Story 3 - [Title] (Priority: P3)

**Goal**: [Brief description of what this story delivers]

**Independent Test**: [How to verify this story works on its own]

### Tests for User Story 3

- [ ] T024 [P] [US3] Fast test for the [decision] decision in apps/[component]/test/[decision].test.ts
- [ ] T025 [P] [US3] Fast test for the [use case] use case with the fakes in apps/[component]/test/[use-case].test.ts

### Implementation for User Story 3

- [ ] T026 [US3] Implement the [decision] decision in apps/[component]/src/domain/[decision].ts
- [ ] T027 [US3] Implement the [use case] use case in apps/[component]/src/app/[use-case].ts
- [ ] T028 [US3] Wire it in apps/[component]/src/main.ts

**Checkpoint**: All user stories should now be independently functional

---

[Add more user story phases as needed, following the same pattern]

---

## Phase N: Polish & Cross-Cutting Concerns

**Purpose**: Improvements that affect multiple user stories

- [ ] TXXX [P] Update every doc this change leaves outdated, such as `AGENTS.md`, How we work or an architecture page, even when the spec does not name it
- [ ] TXXX Prove each critical invariant (CI-###): break its behavior, run its test, see it fail, restore the behavior, and record the failing output
- [ ] TXXX Code cleanup and refactoring
- [ ] TXXX Performance optimization across all stories
- [ ] TXXX [P] Additional fast tests for relevant failure paths
- [ ] TXXX Security hardening
- [ ] TXXX Run quickstart.md validation
- [ ] TXXX Run `bun run check` and record deterministic verification and failure-path evidence
- [ ] TXXX While CI is off: right before the merge, run the synthetic `bun run check` locally and paste its summarized output in the pull request

---

## Dependencies & Execution Order

### Phase Dependencies

- **Setup (Phase 1)**: No dependencies - can start immediately
- **Foundational (Phase 2)**: Depends on Setup completion - BLOCKS all user stories
- **User Stories (Phase 3+)**: All depend on Foundational phase completion
  - User stories can then proceed in parallel (if staffed)
  - Or sequentially in priority order (P1 → P2 → P3)
- **Polish (Final Phase)**: Depends on all desired user stories being complete

### User Story Dependencies

- **User Story 1 (P1)**: Can start after Foundational (Phase 2) - No dependencies on other stories
- **User Story 2 (P2)**: Can start after Foundational (Phase 2) - May integrate with US1 but should be independently testable
- **User Story 3 (P3)**: Can start after Foundational (Phase 2) - May integrate with US1/US2 but should be independently testable

### Within Each User Story

- Tests MUST be written and FAIL before implementation
- Domain decisions and their fast tests first
- Then each port: its type, contract suite, fake and the suite run on the fake
- Then the use cases, tested with the fakes
- Then the real adapters, each with the suite run on it in `test/integration/`, and the wiring in `src/main.ts`
- Story complete before moving to next priority

### Parallel Opportunities

- All Setup tasks marked [P] can run in parallel
- All Foundational tasks marked [P] can run in parallel (within Phase 2)
- Once Foundational phase completes, all user stories can start in parallel (if team capacity allows)
- All tests for a user story marked [P] can run in parallel
- Decisions within a story marked [P] can run in parallel
- Different user stories can be worked on in parallel by different team members

---

## Parallel Example: User Story 1

```bash
# Launch the fast tests of independent decisions together:
Task: "Fast test for the [decision1] decision in apps/[component]/test/[decision1].test.ts"
Task: "Fast test for the [decision2] decision in apps/[component]/test/[decision2].test.ts"

# Then implement those decisions together:
Task: "Implement the [decision1] decision in apps/[component]/src/domain/[decision1].ts"
Task: "Implement the [decision2] decision in apps/[component]/src/domain/[decision2].ts"
```

---

## Implementation Strategy

### MVP First (User Story 1 Only)

1. Complete Phase 1: Setup
2. Complete Phase 2: Foundational (CRITICAL - blocks all stories)
3. Complete Phase 3: User Story 1
4. **STOP and VALIDATE**: Test User Story 1 independently
5. Deploy/demo if ready

### Incremental Delivery

1. Complete Setup + Foundational → Foundation ready
2. Add User Story 1 → Test independently → Deploy/Demo (MVP!)
3. Add User Story 2 → Test independently → Deploy/Demo
4. Add User Story 3 → Test independently → Deploy/Demo
5. Each story adds value without breaking previous stories

### Parallel Team Strategy

With multiple developers:

1. Team completes Setup + Foundational together
2. Once Foundational is done:
   - Developer A: User Story 1
   - Developer B: User Story 2
   - Developer C: User Story 3
3. Stories complete and integrate independently

---

## Notes

- [P] tasks = different files, no dependencies
- [Story] label maps task to specific user story for traceability
- Each user story should be independently completable and testable
- Verify tests fail before implementing
- Commit only when authorized
- Stop at any checkpoint to validate story independently
- Avoid: vague tasks, same file conflicts, cross-story dependencies that break independence

# Verification

## Critical invariant mutations

- CI-001: Removing sample counts from the comparison equality check made a fresh reading with late samples look identical to the person's reviewed result. The focused domain test failed. With the comparison restored, the controller opens a new request; the disposable integration checks that the old request cannot promote.
- CI-002: Removing promotion from the list of unsettled exposure effects made protection choose flag-off while promotion could still apply. The focused domain test failed. The restored controller observes the original promotion first, without delaying the group's alert or releasing ownership.

These were separate mutations of `apps/orchestrator/src/domain/managed-launch.ts`, exercised with `bun test apps/orchestrator/test/domain/managed-launch.test.ts`. Both mutations were reverted.

## Demonstration

The [quickstart](quickstart.md) uses the real Studio API and `orchestrator serve` with a disposable database and local code host. Both provider results and the clock are synthetic. The product result holds on incomplete evidence, presents the two groups when usable, replaces a stale request when samples change, and leaves a competing launch queued while promotion is uncertain. The synthetic tests also cover the legacy waiting state, non-finite differences, provider identity and late-effect protection.

## Visual review

Reviewed disposable-browser captures of the built Concepts, Orchestrator, Studio and Build status pages, and Studio Web's eligible desktop comparison, unavailable mobile comparison and confirmed promotion. The Studio Web standalone relay received synthetic API responses. The browser test verified that entering a note enables promotion and submits the exact current request ID. PNGs are saved under `.openchamber/screenshots/` in the feature worktree.

## Convergence and checks

The implementation covers FR-001–FR-006 and both critical invariants: whole-window evidence, old waiting launches and rechecks, current authorized decisions, durable effects, continued protection and scoped breaches. Follow-ups T010–T011 remain outside the delivery. The implementation converged before code review.

- Rebased onto `main` at `1a08892` after #112 merged.
- After code review, `bun run check` and `bun run check:fast` passed 3,130 synthetic tests across 246 files in 21.5 s and 14.9 s, respectively. The schema check verified 62 event schemas, and the docs check built 21 pages.
- Focused integrations passed 108 tests across six files in 63.5 s: Orchestrator end-to-end, Orchestrator and Studio PostgreSQL stores, capability plugin host, Studio Web rendering and contract export.

## Merge gate

The full integration suite runs once on the feature head rebased over `main` in the merge queue. The delivery checks cover synthetic tests and focused integrations only.

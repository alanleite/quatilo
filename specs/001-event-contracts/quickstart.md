# Quickstart: Validate Event Contracts

How to show, on a clean checkout of the feature branch, that the feature works. The automated steps are deterministic and need no infrastructure. Step 5 is manual and is labeled as such.

## Prerequisites

- Bun 1.4.5 (`packageManager` in `package.json`)
- `bun install`

## 1. Fast tests (US1, US2, US4 and the US3 logic)

```bash
bun test packages/contracts scripts/check.test.ts
```

Expected: every test passes. The test files map to the spec as follows:

- `packages/contracts/test/read.test.ts`: US1 scenarios 1 to 9, and the read half of scenario 10
- `packages/contracts/test/write.test.ts`: US1 scenario 10 (write half) and US2 scenario 5
- `packages/contracts/test/conversion.test.ts`: US2 scenarios 1 to 4 and 6, and SC-005
- `packages/contracts/test/export.test.ts`: US3 scenarios 1 to 4 and 6, and SC-003, SC-004 and SC-006
- `scripts/check.test.ts`: US3 scenario 5
- `packages/contracts/test/glossary.test.ts`: US4 scenario 1 and SC-007 (terms present with non-empty definitions) and FR-020 (the How we work line)

## 2. Exported files are current

```bash
bun run contracts:check
```

Expected: exit 0, with no `changed`, `missing` or `extra` lines.

## 3. Drift is caught (demonstration against the real source)

Commit or stash your work first, so only the demonstration edit is in the tree.

1. In `packages/contracts/src/types/plan-approved.ts`, add an optional field to the v1 payload.
2. Run `bun run check`. Expected: it fails, and its output includes `changed: plan.approved.v1.json` from `contracts:check` (SC-004).
3. Run `bun run contracts:export`, then `bun run contracts:check`. Expected: exit 0.
4. Undo only the demonstration: remove the field you added in step 1, then run `bun run contracts:export` again and confirm `bun run contracts:check` exits 0.

## 4. Full gate

```bash
bun run check
```

Expected: every check passes, including `contracts:check`, `format:check` (which covers the exported files) and `docs:check`.

## 5. Docs pages (manual)

Run `bun run docs:check`, open `/product/concepts.html` and `/contributing/how-we-work.html` in the built site, and take a screenshot of each. Confirm that the Communication section shows Event, Fact, Work item, Envelope and Actor, that each definition has the same meaning as in `docs/architecture/communication.md` (manual comparison), and that "One command" lists the contracts drift check. Record the screenshot paths in the pull request.

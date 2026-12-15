# Implementation Plan: Event Contracts

**Git Branch**: `001-event-contracts` | **Feature Directory**: `specs/001-event-contracts` | **Date**: 2026-12-03 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/001-event-contracts/spec.md`

## Summary

Fill `packages/contracts` with the event envelope, the first two event types (`plan.approved` v1, a Studio fact; `session.run` v1, an Orchestrator work item), validation for reading and writing that returns the current version or one of four refusal categories, step-by-step conversion of older versions, and a deterministic JSON Schema export with a drift check in `bun run check`. Everything is built from Zod 4 schemas without refinements, so each exported file states exactly what the validator checks. The export passes its output through the repository's Biome formatter, so export, drift check and format check agree byte for byte. The glossary in `docs/product/concepts.md` gains event, fact, work item, envelope and actor, and `docs/contributing/how-we-work.md` lists the new check. All tests are fast and need no infrastructure. See `research.md` for the decisions.

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**: `zod` 4.6.7, exact pin, MIT (the decision "Event contracts: Zod with a fixed envelope"); dev only: `@types/bun` 1.4.5, exact pin, MIT (typechecked tests, `research.md` R3). No other new dependency; the JSON Schema export uses Zod's built-in `z.toJSONSchema`.

**Storage**: N/A. The exported schema files are committed to the repository.

**Testing**: `bun test`, fast tests only, in `packages/contracts/test/` and `scripts/check.test.ts`; no `integration` directory in this feature. Deterministic scripts: `contracts:export` and `contracts:check`. Final gate: `bun run check`.

**Target Platform**: Bun 1.4.5 inside Studio, the Orchestrator and the Runner; the export runs on engineers' machines, in the pre-commit hook and in CI (ubuntu-latest).

**Project Type**: Library (a workspace package) plus one command-line script.

**Performance Goals**: None specific; validation is a single pass of in-memory schema checks.

**Constraints**: No refinements or transforms in schemas (R2). Validation never throws. Byte-identical export across runs, already in the repository's Biome format (R9). No I/O in `src/` except the export helpers, which take a directory argument and call the repository's Biome to format.

**Scale/Scope**: 2 production types, 1 version each; 1 test-only type with 3 versions; 2 exported files.

## Constitution Check

*GATE: Must pass before Phase 0 research. Re-check after Phase 1 design.*

| Principle | Result | Evidence |
|-----------|--------|----------|
| I. Platform, Not Methodology | Not applicable | Event types are platform plumbing, not a company process; no flow behavior is coded. |
| II. AI Builds, People Decide | Pass | `plan.approved` requires actor kind `person` and the exact `artifactVersion` (FR-007). This adds to, and does not replace, the future database rule. |
| III. Only Approved Work Runs | Pass (supports) | The approval fact carries the exact approved version, which later dispatch checks need. Enforcement at dispatch is out of scope. |
| IV. Deterministic Validation; Unknown Is Not Success | Pass | Unknown types and versions are refused, never passed through. Every acceptance criterion maps to a fast test (quickstart). Failure paths tested: unknown type, unknown and newer version, invalid envelope, wrong owner, non-person approver, order misuse, invalid payload, converter that throws or returns an invalid payload, missing converter, stale, missing and extra export files. |
| V. Safe Effects in Production | Not applicable | No production effects. |
| VI. Isolated, Least-Access Agent Sessions | Not applicable | `session.run` is only a contract; nothing executes. |
| VII. Open, Vendor-Neutral and API-First | Pass | Dependencies are MIT, compatible with Apache-2.0; the export is a language-neutral standard. No vendor is involved. |
| VIII. Evidence Over Claims | Pass | Evidence: test and check output. The screenshot reviews of `/product/concepts.html` and `/contributing/how-we-work.html` are manual and labeled; the drift demonstration in quickstart step 3 is manual and labeled. |
| IX. Simplicity and Small Steps | Pass | One existing package, one runtime dependency, one dev dependency, one script. Formatting reuses the Biome already in the repository instead of a new package (R9); the `checksFor` extraction is the smallest change that makes the check list testable (R10). |

**Constraints**:

- Owning components are named: the contracts are shared code, `plan.approved` belongs to Studio and `session.run` to the Orchestrator.
- The vocabulary is added to `docs/product/concepts.md` in this change.
- The plan follows `docs/architecture/decisions.md`: Bun, TypeScript, Zod 4, fast tests.
- No new cross-cutting technology. No secrets.

**Post-design re-check**: Pass, unchanged. No violations, so Complexity Tracking is empty.

## Project Structure

### Documentation (this feature)

```text
specs/001-event-contracts/
├── spec.md
├── plan.md               # this file
├── research.md           # decisions R1–R11
├── data-model.md         # envelope, types, refusal, export file
├── quickstart.md         # validation guide
├── contracts/
│   └── public-api.md     # package exports and export command
├── checklists/
│   └── requirements.md
└── tasks.md              # /speckit.tasks
```

### Source Code (repository root)

```text
packages/contracts/
├── package.json          # + zod 4.6.7, devDependency @types/bun 1.4.5, exports "." → ./src/index.ts
├── tsconfig.json         # include src, test and scripts; Bun types
├── AGENTS.md             # + how to export and check schemas
├── src/
│   ├── index.ts          # public entry (contracts/public-api.md)
│   ├── envelope.ts       # producers, actor kinds, field schemas, written/read envelope builders
│   ├── define.ts         # defineEventType and definition types
│   ├── registry.ts       # createRegistry with completeness checks
│   ├── refusal.ts        # Refusal types and Zod issue mapping
│   ├── validate.ts       # readEvent / validateEventForWrite over a registry, conversion chain
│   ├── export.ts         # renderSchemas, compareSchemas
│   ├── production.ts     # production registry: plan.approved, session.run
│   └── types/
│       ├── plan-approved.ts
│       └── session-run.ts
├── scripts/
│   └── export-schemas.ts # [--check] [--dir <path>]
├── schemas/              # generated, committed, formatted by the repository's Biome
│   ├── plan.approved.v1.json
│   └── session.run.v1.json
└── test/
    ├── fixtures.ts       # plain-object event builders
    ├── test-type.ts      # test-only type (3 versions), never in the production registry
    ├── read.test.ts
    ├── write.test.ts
    ├── conversion.test.ts
    ├── export.test.ts
    └── glossary.test.ts

package.json              # + contracts:export, contracts:check
scripts/check.ts          # checksFor(fast) over one registry of checks, runs contracts:check in both modes
scripts/check.test.ts     # asserts contracts:check is in both modes
bun.lock                  # updated by bun install
docs/product/concepts.md          # + Communication section with five terms
docs/contributing/how-we-work.md       # + contracts drift check in "One command"
```

**Structure Decision**: The feature lives in the existing `packages/contracts` workspace. No app changes, because no component consumes the contracts yet. Root changes are limited to the check wiring, the glossary and one line in How we work.

## Acceptance Mapping

| Spec item | Proven by |
|-----------|-----------|
| US1 scenarios 1–2, SC-006 (types) | `read.test.ts`: valid `plan.approved` and `session.run` come back as `ok` results with typed fields; `eventTypes` lists exactly the two types and their owners |
| US1 scenario 3 (unknown type) | `read.test.ts`: `"plan.rejected"`, `"Plan.Approved"`, `"plan.approved "`, `"constructor"`, `"__proto__"`, `"toString"` → `unknown-type`, naming the type |
| US1 scenario 4 (unknown version) | `read.test.ts`: version 2 and 99 of `plan.approved` → `unknown-version`, naming the type and version |
| US1 scenario 5 (bad version) | `read.test.ts`: `0`, `-1`, `1.5`, `"1"` → `invalid-envelope` on `version` |
| US1 scenario 6 (envelope), FR-005 | `read.test.ts`: each required field removed in turn, `actor.kind` and `producer` outside their closed sets, time without zone, bad UUID, extra top-level key, and `null`, array and primitive inputs → `invalid-envelope` naming the field |
| US1 scenario 7 (payload) | `read.test.ts`: missing or empty `instructions`, extra payload key, and a missing, `null`, array or string `payload` → `invalid-payload` naming the field |
| US1 scenario 8 (owner) | `read.test.ts`: `session.run` from `studio`, `plan.approved` from `orchestrator` → `invalid-envelope` on `producer` |
| US1 scenario 9 (approver) | `read.test.ts`: `plan.approved` with `component` or `agent-session` actor → `invalid-envelope` on `actor.kind` |
| US1 scenario 10 (order) | `write.test.ts`: `order` present → refused; `read.test.ts`: `order` missing, `0`, `1.5` → refused |
| US2 scenarios 1–2 | `conversion.test.ts`: test-only v1 and v2 → v3 with every envelope field except `version` preserved, including `order` and the optional fields; v3 unchanged |
| US2 scenario 3 | `conversion.test.ts`: converter returning an invalid payload for the next version (including an invalid v2 that the 2→3 converter would turn into a valid v3), and converter that throws → `invalid-payload` with `conversion`, and the caller does not throw |
| US2 scenario 4, SC-005 | `conversion.test.ts`: removing each converter in turn makes `createRegistry` throw naming the type and version; a version gap throws too |
| US2 scenario 5 | `write.test.ts`: test-only v1 for writing → `invalid-envelope` on `version` |
| US2 scenario 6 | `conversion.test.ts`: the production `eventTypes` does not include the test-only type, and `readEvent` refuses it as `unknown-type` |
| US3 scenarios 1, 6, SC-003 | `export.test.ts`: export twice into a temp dir gives byte-identical output; the output is unchanged by Biome formatting; re-export after a schema change, then check passes. `bun run format:check` covers the committed files |
| FR-015 | `export.test.ts`: each exported file parses as JSON Schema draft 2020-12 with title `<type> v<version>`, the envelope's required keys, the payload keys and `additionalProperties: false` |
| US3 scenarios 2–4, SC-004 | quickstart step 3 runs `bun run check` against a changed production schema; `export.test.ts`: script `--check` on a temp dir with a changed, deleted or extra file exits 1 and names it; a registry with a changed `plan.approved` v1 payload reports `changed: plan.approved.v1.json` |
| US3 scenario 5 | `scripts/check.test.ts`: `checksFor(true)` and `checksFor(false)` include `contracts:check` |
| SC-002, FR-010 | Each category has tests asserting it and only it (the `category` field is compared exactly), and asserting the refusal's `id`, `type` and `version` when readable |
| US4, SC-007 | `glossary.test.ts` (terms present); `bun run docs:check`; manual screenshot of `/product/concepts.html` |
| FR-020 | `glossary.test.ts` (the How we work line names the contracts drift check); `bun run docs:check`; manual screenshot of `/contributing/how-we-work.html` |
| SC-001 | Every test above is fast; each assertion compares the exact category, path or output, so removing the behavior fails it |

## Follow-ups (not part of this feature)

- Freeze exported versions at the first release (clarification 4).

## Complexity Tracking

No violations.

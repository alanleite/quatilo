# Artifact analysis

## Review round 1: artifact review of feature artifacts

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| Sol | `openai/gpt-6.1-sol` | `ses_d88d2d979ffeCTtXQhMV1ivQZ8` | 2026-12-15 00:49:26 UTC | 00:49:39 UTC | 00:50:02 UTC | R1-1 |
| Sonnet | `claude-agent/sonnet` | `ses_d88d2b05effe7xQuuUNvPRBQNu` | 2026-12-15 00:49:26 UTC | 00:49:50 UTC | 00:52:39 UTC | R1-2–R1-6 |

Sonnet completed its initially partial reading in the same session.

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| R1-1 | in scope | high | Retry filtering can change when a formerly version-only file becomes a disregarded library file. | `contracts/round-library.md:7`, `tasks.md:25` | Sol | fix: freeze filtered manifests and add a regression task. |
| R1-2 | in scope | medium | Legacy in-flight snapshots and generated history origin were implicit. | `spec.md:53`, `spec.md:60-69` | Sonnet | fix: clarify the spec without changing the approved design. |
| R1-3 | in scope | low | Quota attempts, revision tests, filtering and excluded-file precedence needed explicit wording. | `spec.md:46`, `spec.md:68`, `tasks.md:35-46` | Sonnet | fix: clarify the spec, contract and tasks. |
| R1-4 | in scope | medium | Hash verification must respect the application boundary. | `tasks.md:38`, `plan.md:27`, `research.md:13` | Sonnet | fix: name the existing `ContentStore.hash` port in the task. |
| R1-5 | in scope | low | Generated-fact naming needs alignment with the architecture. | `tasks.md:41`, `research.md:23` | Sonnet | fix: implement the approved architecture while preserving historical events in T020. |
| R1-6 | in scope | low | Text with an unknown extension is ambiguous. | `contracts/round-library.md:11` | Sonnet | fix: name existing `validateLibraryFile` behavior in the contract: valid UTF-8 is plain text except explicit exclusions. |
| R1-7 | out of scope | | Blob cleanup. | `research.md` | Sonnet | needs decision: T031. |
| R1-8 | out of scope | | Advance quota warnings. | `contracts/round-library.md` | Sonnet | needs decision: T032. |
| R1-9 | out of scope | | Renaming or replacing generated files. | `contracts/round-library.md` | Sonnet | needs decision: T033. |

Verdict: fix and run round 2; the high finding was fixed.

Follow-ups from review: out-of-scope items need decision; see T031–T034 in round 2.

## Review round 2: artifact review of feature artifacts

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| Sol | `openai/gpt-6.1-sol` | `ses_d88cfa31bffeL3LC4aWZZWHwNr` | 2026-12-15 00:52:53 UTC | 00:53:09 UTC | 00:53:29 UTC | No defects |
| Sonnet | `claude-agent/sonnet` | `ses_d88cf7538ffeeqwE0wumLbd3jE` | 2026-12-15 00:52:53 UTC | 00:53:21 UTC | 00:53:31 UTC | R2-1–R2-3 |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| R2-1 | in scope | medium | Legacy retry, quota race ordering, duplicate accounting and mutation-proof evidence needed to be explicit. | `tasks.md:24`, `tasks.md:45-46`, `data-model.md:11` | Sonnet | fix: clarify the tasks and data model. |
| R2-2 | out of scope | | Exclude additional filename extensions. Reported as medium. | `contracts/round-library.md:11` | Sonnet | rejected: a new file-type restriction; the existing library validates content and already excludes `.htm`, `.html` and `.svg`, and the approved design names HTML and SVG, not a new extension policy. |
| R2-3 | in scope | low | Review record and status. | `tasks.md:9`, `spec.md:5-9` | Sonnet | fix: record the review here; draft status and checklist do not prevent the approved plan. |
| R2-4 | out of scope | | Blob cleanup. | `research.md` | Sonnet | needs decision: T031. |
| R2-5 | out of scope | | Advance quota warnings. | `contracts/round-library.md` | Sonnet | needs decision: T032. |
| R2-6 | out of scope | | Renaming or replacing generated files. | `contracts/round-library.md` | Sonnet | needs decision: T033. |
| R2-7 | out of scope | | Earlier per-file quota warnings. | `contracts/round-library.md` | Sonnet | needs decision: T034. |

Verdict: pass; no remaining high findings.

Follow-ups from review: T031, T032, T033 and T034 are out of scope and need decision.

## Review round 1: code review of the branch against b7105f1

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| Sol | `openai/gpt-6.1-sol` | `ses_d88b878eeffe0pVovfurZaLsWF` | 2026-12-15 01:18:11 UTC | 01:18:28 UTC | 01:20:42 UTC | C1–C4 |
| Sonnet | `claude-agent/sonnet` | `ses_d88b8406bffeRIIIKy1lUrHixO` | 2026-12-15 01:18:11 UTC | 01:18:42 UTC | 01:23:47 UTC | C2, C4–C9 |

Both reviewers completed their initially partial reading in the same sessions.

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1 | in scope | medium | `fields.json` was not checked against its reported size and hash. | `apps/studio/src/app/handle-fact.ts` | Sol | fix: verify both before parsing and test failures. |
| C2 | in scope | medium | Unsupported binary outputs could fail admission on name or size rather than remain version-only. | `apps/studio/src/domain/library-file.ts` | Sol, Sonnet | fix: classify unknown-extension content before applying library limits. |
| C3 | in scope | medium | Extension lookup accepted inherited object properties. | `apps/studio/src/domain/library-file.ts` | Sol | fix: use `Object.hasOwn` and test `.constructor` and `.__proto__`. |
| C4 | in scope | low | Version response metadata and endpoint contract differed. | `specs/007-studio/contracts/api.md` | Sol, Sonnet | fix: document all returned fields and the version endpoint. |
| C5 | in scope | medium | A full 20-file result lacked an end-to-end ID allocation test. | `apps/studio/test/app/context.test.ts` | Sonnet | fix: test 20 admissions and facts through the round use case. |
| C6 | in scope | low | Web history test used a non-existent action. | `apps/studio-web/test/integration/page.test.tsx` | Sonnet | fix: use `added`. |
| C7 | in scope | low | Generated admission's duplicate-ID branch was unreachable from its only caller. | `apps/studio/src/domain/library.ts` | Sonnet | fix: remove the dead branch and its synthetic-only test. |
| C8 | in scope | low | Task paths and the CI-002 mutation description did not match the evidence. | `tasks.md`, `plan.md` | Sonnet | fix: correct paths and describe the demonstrated duplicate-admission mutation. |
| C9 | in scope | low | A raw round ID is hard to read in history. | `apps/studio-web/src/adapters/page/screens/Library.tsx` | Sonnet | rejected: the ID is truthful, with step and version alongside; no required behavior is broken. |
| C10 | in scope | low | Output was said to be read before the artifact lock. | `apps/studio/src/app/handle-fact.ts` | Sonnet | rejected: `loadArtifact(tx, id, true)` occurs before `observe`. |
| C11 | out of scope | | Existing human-file fact names differ from architecture. | `docs/architecture/studio.md:280-281` | Sonnet | needs decision: T035; the behavior predates this change. |
| C12 | out of scope | | A round-less version's selection timing was questioned. | `apps/studio/src/domain/decisions.ts` | Sonnet | rejected: no human-edited version path was identified; the first skill-free version records the selection at creation as required. |

Verdict: pass after in-scope medium and low fixes. Follow-ups from review: T035 needs decision.

# Analysis: The Studio, first delivery

`/speckit.analyze` with the `quatilo-review` skill, in delegated mode.

## Review round 1: artifact review of specs/007-studio

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_daa54d3deffeJiJlMUd6KxCYE5 | 2026-12-08T12:39:56Z | 2026-12-08T12:40:13Z | 2026-12-08T12:40:47Z | 4 |
| B | claude-agent/sonnet | ses_daa54ae62ffev0Pcgz4OLMG4G4 | 2026-12-08T12:39:56Z | 2026-12-08T12:40:22Z | 2026-12-08T12:41:41Z | 9, and 5 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| F1 | in scope | high | A recorded version keeps no value type, so saving an input would need the catalog again | data-model.md:17 | A | fix: `value_type` per version field; FR-010 and Key Entities say so |
| F2 | in scope | high | Reaction facts omit the snapshot FR-013 requires | research.md:30 | A | fix: `snapshot` in both payloads (contracts and R5) |
| F3 | in scope | medium | "Declared field" means the flow's fields in the check but every current field in the instructions | contracts/round.md:63, data-model.md:82 | A, B | fix: the flow's declared fields; the input marks them `declared` |
| F4 | in scope | medium | `quatilo user add` takes `--workspace` in FR-036 and `--data` in cli.md | spec.md:246 | A, B | fix: FR-036 follows cli.md |
| F5 | in scope | medium | A missing-hash problem could carry a hash to the API | data-model.md:79 | B | fix: problems name the path; T023 tests it |
| F6 | in scope | medium | No test of User Story 6 scenarios 1 and 2 | tasks.md:80 | B | fix: T033 checks the database users and SIGINT |
| F7 | in scope | medium | No test of the updates stream | tasks.md:70 | B | fix: T030 tests it on the real server |
| F8 | in scope | low | Locks tested only on fakes that serialize | research.md:70 | B | fix: T027 adds a concurrency test on PostgreSQL |
| F9 | in scope | low | Asking again: new round or reset? | data-model.md:14 | B | fix: a new round |
| F10 | in scope | low | Key Entities omit `waiting` | spec.md:260 | B | fix |
| F11 | in scope | low | `up` with a leftover container or a busy port | contracts/cli.md:14 | B | fix: exit 2; T031 tests it |
| O1 to O5 | out of scope | | Stream credentials for browsers, insert-only grants, other Studio facts' writers, HTML served from the API, expired tokens | api.md, data-model.md | B | needs decision: T081 to T085 |

Verdict: fix and run round 2. F1 and F2 align the artifacts with what the page and FR-013 already say, so they are mechanical corrections and need no approval.

Follow-ups from review: T081 to T085, needs decision, out of scope, raised by claude-agent/sonnet.

## Review round 2: artifact review of specs/007-studio

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_daa5206fcffe691osJMi63zHyN | 2026-12-08T12:43:03Z | 2026-12-08T12:43:16Z | 2026-12-08T12:44:01Z | 1 |
| B | claude-agent/sonnet | ses_daa51e132ffeRETeA2b811b7Q5 | 2026-12-08T12:43:03Z | 2026-12-08T12:43:25Z | 2026-12-08T12:44:50Z | 8, and 4 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| F12 | in scope | high | A required read-only field in a step without a start skill would be recorded and approved empty | spec.md:322 | A | fix: flow validation refuses it (spec FR-002, workspace.md, T010); it applies the page's rule |
| F13 | in scope | medium | The components' grants are never tested | tasks.md:68 | B | fix: T028 acts as `quatilo_components` |
| F14 | in scope | medium | The copy of the flow has no test | spec.md:113 | B | fix: T022 adds `flow-copy.test.ts` |
| F15 | in scope | medium | Mixed failures and a given-up item are not tested on the real queue | tasks.md:71 | B | fix: T030 adds both |
| F16 | in scope | low | T004 edits files T005 and T006 edit | tasks.md:36 | B | fix: T004 after them |
| F17 | in scope | low | FR-039 names Runner page changes already made | spec.md:252 | B | fix: dropped |
| F18 | in scope | low | T083 cites the wrong line | tasks.md:100 | B | fix |
| F19 | in scope | low | Who may ask again | spec.md:220 | B | fix: any signed-in person |
| F20 | in scope | low | The order of refusals | spec.md:201 | B | fix: FR-009 states it |
| O6 to O9 | out of scope | | Password length and sign-in rate limit, a leftover container, a stream past its token, body sizes | cli.md, research.md, api.md | B | needs decision: T086 to T089 |

Verdict: continue. Round 2 is the one extra round; F12, its only high finding, is fixed within the fix limit, as a rule the page already states, so no high finding remains and no further round starts.

Follow-ups from review: T081 to T089, needs decision, out of scope, raised by claude-agent/sonnet.

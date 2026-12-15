# Analysis: The Studio web app

`/speckit.analyze` with the `quatilo-review` skill, in delegated mode.

## Review round 1: artifact review of specs/008-studio-web

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_da9e6e739ffe5rmH25JfgdSRSb | 2026-12-08T14:40:02Z | 2026-12-08T14:40:18Z | 2026-12-08T14:40:52Z | 1 |
| B | claude-agent/sonnet | ses_da9e6bf60ffeDlX0gPu0L85oVm | 2026-12-08T14:40:02Z | 2026-12-08T14:40:26Z | 2026-12-08T14:42:08Z | 11, and 4 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| F1 | in scope | high | Performing the reaction plan (save, wait, react) has no test; only the plan's decision and a static render are tested | plan.md:41, tasks.md:65 | A, B | fix: `performReaction` in `src/adapters/page/reaction.ts`, tested on the fake with a held and a refused save; SC-004 says so |
| F2 | in scope | medium | A change made while the stream is closed is never read | spec.md FR-017 | B | fix: read again each time the stream opens |
| F3 | in scope | medium | Bun closes an idle connection after 10 s, before Studio's 15 s keep-alive; a closed page does not close the call to Studio | contracts/web.md:26 | B | fix: no idle timeout for passed calls, abort passed on; T014 tests both |
| F4 | in scope | medium | A draft is not tied to its version, so a reload could save it into a new version | data-model.md:17 | B | fix: drafts carry their version; the plan leaves others out |
| F5 | in scope | medium | The follow loop (reconnect, read again) has no test | plan.md:44 | B | fix: `followUpdates` in `src/adapters/page/follow.ts`, tested on the fake with a fake clock |
| F6 | in scope | medium | No task confirms the rules reach `.tsx` | tasks.md T002 | B | fix: T002 says Biome now reads `.tsx`; the architecture check and `bun test` already match `.tsx` (`codeFile` in scripts/check-architecture.ts) |
| F7 | in scope | low | "Added in this version" is wrong for a field kept from an earlier version | spec.md FR-008 | B | fix: "added by AI" |
| F8 | in scope | low | Nothing in the API says whether a step takes a revision request; `actions` also leaves it out while an input is empty | spec.md FR-009 | B | fix: `step.skills` in the step response (FR-024); "number" defined as a decimal |
| F9 | in scope | low | The web port is checked on `127.0.0.1` even when the app listens elsewhere | contracts/cli.md:11 | B | fix: checked on `--web-host` |
| F10 | in scope | low | The manifest test allows `@quatilo/contracts`, which a copy cannot resolve | spec.md SC-006 | B | fix: no Quatilo package at all |
| F11 | in scope | low | No task for the fixtures; the relay has no test; the integration test's data; an artifact with no flow run has no name | tasks.md | B | fix: T012 creates the fixtures, T017 tests the relay, T013 recreates the database as Studio's tests do, data-model names an artifact by its id alone |
| F12 | in scope | low | The browser walk cannot be repeated from the repository | research.md:57 | B | fix: R8 and T024 say it is evidence, not a check, and why the driver stays outside |
| O1 to O3 | out of scope | | A content-security-policy header and `sessionStorage`; passing only known paths to Studio; signing out every tab | contracts/web.md, spec.md | B | needs decision: T026 to T028 |
| O4 | out of scope | | Comparing screens with the mockups by a check | spec.md FR-019 | B | rejected: the screenshots of each screen are reviewed against the mockups (SC-002); a pixel comparison would hold the app to static mockups |

Verdict: fix and run round 2. The fixes align the artifacts with what the spec already asks; F8 adds `step.skills` to the small API change the input allows, beside `step.fields`.

Follow-ups from review: T026 to T028, needs decision, out of scope, raised by claude-agent/sonnet.

## Review round 2: artifact review of specs/008-studio-web

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_da9e37931ffeCcqYnCTV7vlWpP | 2026-12-08T14:43:48Z | 2026-12-08T14:44:02Z | 2026-12-08T14:44:39Z | 2 |
| B | claude-agent/sonnet | ses_da9e350f1ffefn3NW9pYNDoVjj | 2026-12-08T14:43:48Z | 2026-12-08T14:44:11Z | 2026-12-08T14:45:07Z | 6, and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| F13 | in scope | high | The session's handling (sign-in kept, refused, unreachable, sign-out, a later `unauthenticated`) has no executable test | tasks.md:61 | A | fix: `session.ts` in the page adapter with `test/integration/session.test.ts` (T017, plan) |
| F14 | in scope | medium | The files' paths and sizes, which Out of Scope promises, are in no requirement, model or test | spec.md:217 | A, B | fix: FR-013, the step page's and version page's files, T021 |
| F15 | in scope | medium | A first value typed in a required input cannot enable the buttons, since Studio lists the reactions only after the save | data-model.md:32 | B | fix: on an open step the drafts enable the buttons; acceptance scenario 7 of US3; T007 tests it |
| F16 | in scope | medium | `performReaction` and `followUpdates` sit in the page adapter, not `src/app/`, with no stated deviation | plan.md:145 | B | fix: recorded in Complexity Tracking with its reason and its end |
| F17 | in scope | low | The decimal sentence reads as if `12`, `-3` and `2.5` were refused | spec.md:175 | B | fix |
| F18 | in scope | low | A dropped draft vanishes silently | spec.md:147 | B | fix: the page shows the text it did not send |
| F19 | in scope | low | `0.0.0.0` would print as an address nobody opens | contracts/cli.md:12 | B | fix: a wildcard host prints as `127.0.0.1` |
| O5 | out of scope | | Studio could give the attempt limit | data-model.md:30 | B | needs decision: T029 |
| O6 | out of scope | | The proxy passes no `accept` header | contracts/web.md:26 | B | rejected: Studio's server reads no `accept` header (apps/studio/src/main.ts) |

Verdict: continue with follow-ups. Round 2 was the extra round, so no round 3 runs. F13, the one high finding, had a fix within the fix limit, a test of a function the plan already has, so it was fixed in the artifacts rather than left as a follow-up; the code review after `/speckit.converge` checks it in the code.

Follow-ups from review: T026 to T029, needs decision, out of scope, raised by claude-agent/sonnet.

## Code review round 1, after `/speckit.converge`

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_da9b1a90cffe32p5UZ6rdteiwJ | 2026-12-08T15:37:50Z | 2026-12-08T15:38:26Z | 2026-12-08T15:41:47Z | 6 |
| B | claude-agent/sonnet | ses_da9b175faffeHFLjCq7fZqOxQC | 2026-12-08T15:37:50Z | 2026-12-08T15:38:39Z | 2026-12-08T15:39:50Z | 4, and 3 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| C1 | in scope | blocker | Text typed while a reaction is on its way is erased when it succeeds | apps/studio-web/src/adapters/page/screens/Step.tsx:606 | A | fix: inputs take no typing while busy; render test |
| C2 | in scope | high | An answer cut off or not JSON becomes a successful `null` | apps/studio-web/src/adapters/http-studio-api.ts:53 | A | fix: `unreachable` unless the body reads and decodes, 204 excepted; tests with a cut, truncated and empty body |
| C3 | in scope | high | Approving a step does not open the next one (US1 scenario 4) | apps/studio-web/src/adapters/page/screens/Step.tsx:600 | A | fix: when Studio answers `finished`, the page goes to the next step (`nextStep`, tested) |
| C4 | in scope | medium | A refused reload is not shown once a screen has content | apps/studio-web/src/adapters/page/screens/Step.tsx:643, Artifact.tsx:120 | A | fix: the refusal shows above the last content |
| C5 | in scope | medium | A finished step hides the approved version's comments | apps/studio-web/src/domain/step-page.ts:216 | A | fix: comments of the approved version from the history; tests |
| C6 | in scope | medium | The page's wait leaves an abort listener every second | apps/studio-web/src/adapters/page/follow-hook.ts:7 | A | fix: removed when the wait ends; test |
| C7 | in scope | low | Two comments on `portFree` | apps/cli/src/ports.ts:37 | B | fix |
| C8 | in scope | low | `--port 1e3` is accepted | apps/studio-web/src/domain/command.ts:56 | B | fix: digits only; test |
| C9 | in scope | low | A call aborted before it is made stays queued in the relay | apps/studio-web/src/adapters/page/relay.ts:60 | B | fix; test |
| C10 | in scope | low | The relay builds a body for 205 and 304 | apps/studio-web/src/adapters/page/relay.ts:81 | B | fix |
| O7 | out of scope | | The token in `localStorage` | apps/studio-web/src/adapters/page/session.ts:48 | B | needs decision: already T026 |
| O8 | out of scope | | No time or size limit on passed bodies | apps/studio-web/src/adapters/proxy.ts:11 | B | needs decision: T030 |
| O9 | out of scope | | The port check races the start | apps/cli/src/app/up.ts:86 | B | needs decision: T031 |

Verdict: fix and run round 2.

## Code review round 2

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| -------- | ----- | ------- | ---------- | ------- | -------- | -------- |
| A | openai/gpt-6.1-sol | ses_da9a450bbffeigd6jYVoFvsTur | 2026-12-08T15:53:00Z | 2026-12-08T15:53:01Z | 2026-12-08T15:54:49Z | 3 |
| B | claude-agent/sonnet | ses_da9a41d5dffe439ow1Amv5Isee | 2026-12-08T15:53:00Z | 2026-12-08T15:53:14Z | 2026-12-08T15:55:41Z | 2, and 2 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| -- | ----- | -------- | ------- | -------- | -------- | -------- |
| D1 | in scope | blocker | A slow save started on leaving a field can land after the reaction's save of a newer value, so the approval records the older one | apps/studio-web/src/adapters/page/screens/Step.tsx:568 | A | fix: one line for a step's writes (`serial.ts`); `test/integration/serial.test.ts` |
| D2 | in scope | high | A refused comment loses its text | apps/studio-web/src/adapters/page/kit/review.tsx:227 | A | fix: the composer keeps its text until Studio accepts (`domain/composer.ts`), at most 10,000 characters; `test/domain/composer.test.ts` |
| D3 | in scope | medium | An input of an unknown component has no note in the history or a finished step | apps/studio-web/src/adapters/page/screens/Version.tsx:62, Step.tsx:107 | A | fix: the same note above everyone's values; render test |
| D4 | in scope | low | An IPv6 host prints as an address that cannot be opened | apps/cli/src/app/up.ts, apps/studio-web/src/main.ts | B | fix: brackets; test |
| D5 | in scope | low | An updates stream that breaks after opening ends without saying so | apps/studio-web/src/adapters/http-studio-api.ts:147 | B | fix: it yields `unreachable`; test |
| O10 | out of scope | | Security headers and a Host or Origin check | apps/studio-web/src/main.ts:34 | B | needs decision: T032 |
| O11 | out of scope | | No size limit on passed bodies | apps/studio-web/src/adapters/proxy.ts:24 | B | needs decision: already T030 |

Verdict: continue with follow-ups. Round 2 was the extra round, so no round 3 runs. Each in-scope finding had a fix within the fix limit, inside the files and mechanisms the change already has, and the maintainer asked for them to be fixed with a test each, so they were fixed rather than left as follow-ups; each test was seen failing with its fix removed. The fixes were not reviewed by another round.

# Artifact analysis: Close Pilot verification gaps

The spec has no unresolved design or scope question. The existing workspace and
adapter contracts are sufficient. T001 covers example setup and resource checks,
T002 covers the two example flows, T003 covers the managed simulation, T004
covers the Studio Web controls, and T005–T006 cover docs and verification.

## Review round 1: artifact review

| Reviewer | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d8748c7ceffeebV10l2Sp6LrCw` | 08:00 | 08:00:05 | 08:00:26 | 1 |
| `claude-agent/sonnet` | `ses_d8748c7ccffeKcwnPm3C13fhDI` | 08:00 | 08:00:04 | 08:00:04 | 9 |

| Scope | Severity | Finding and location | Reviewer | Decision |
| --- | --- | --- | --- | --- |
| In scope | High | Direct approval had only loader evidence (`tasks.md`, T002). | GPT | Add the approval-before-input refusal, save, successful approval and absence of AI work. |
| In scope | High | Existing consumers needed a prepared or deliberately plugin-free fixture (`plan.md`, workspace). | Sonnet | Specify setup and the validation refusal before preparation; name the fixture changes. |
| In scope | Medium | The request identity, note and visible confirmation were underspecified (`tasks.md`, T004). | Sonnet | State all three assertions. |
| In scope | Medium | Resource checks needed negative evidence and freshness (`spec.md`, SC-001). | Sonnet | Test missing and stale resources using the real host. |
| In scope | Medium | The reported count needed a suite, date and source, and the dated post should preserve its historical scope (`spec.md`, FR-005). | Sonnet | Attribute the historical count to the December 15 independent verification on `7faa5e0`. |
| In scope | Medium | The command's old documentation needed updating (`tasks.md`, T005). | Sonnet | Name the affected instructions and retain a runnable legacy test command. |
| In scope | Low | The simulated approvals and expected facts needed explicit labels and evidence (`spec.md`, FR-003 and SC-002). | Sonnet | Label the accounts and observations and state each scenario's evidence. |

Verdict: mechanical corrections applied and round 2 run. T007–T008 record the separate proposals.

## Review round 2: artifact review

| Reviewer | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d87473ccbffeL02nFMa7E7IRLB` | 08:01:24 | 08:01:48 | 08:02:05 | 0 |
| `claude-agent/sonnet` | `ses_d87473cc7ffeLLEQXyARR9lWQV` | 08:01:24 | 08:01:45 | 08:01:45 | 10 |

| Scope | Severity | Finding and location | Reviewer | Decision |
| --- | --- | --- | --- | --- |
| In scope | High | The historical count allegedly lacked a source or same-commit rerun (`spec.md`, FR-005). | Sonnet | Rejected: FR-005 cites the independent verification and commit. Its December 15 report records `bun run test:pilot`, 77 passed, 0 skipped, 6 files, 164.4 s. A new test run is different evidence. |
| In scope | Medium | Verify both mockup skills and the simulation's labels (`tasks.md`, T002–T003). | Sonnet | Check both skill instructions and capture the labeled simulation output. |
| In scope | Medium | Example consumers and offline preparation needed concrete coverage (`plan.md`, workspace). | Sonnet | Check callers, name fixture exclusions, build from the checkout without registry downloads and verify state paths and unprepared validation. |
| In scope | Low | Staleness needed an explicit clock and the resolution test needed refusal coverage and a clear boundary (`tasks.md`, T001 and T004). | Sonnet | Inject time for stale evidence, add the HTTP refusal case and label the proof as a control test. |
| In scope | Low | The dated post might predate verification (`spec.md`, FR-005). | Sonnet | Rejected: the post's publication date and the verification are both December 15. |

The references to existing commands and the retained replay test are evidence
boundaries, not proposals for new work.

Verdict: pass. No further artifact review round is required.

## Convergence

- FR-001 / SC-001: the example validator refuses the unprepared registry and
  accepts it after setup. The real host loads all providers and confirms the
  sample flag and metrics, reports an unknown metric as absent, and refuses a
  stale timestamp. Both source and compiled candidate validators were run.
- FR-002 / SC-001: Studio loads the example fields and skills, refuses approval
  before `feedback` is filled, and finishes that form without an AI session.
  Both example spec skills name the mockup and its version file. No live model
  was used to generate a mockup.
- FR-003 / SC-002: `bun run launch:simulation` ran three managed launches on
  disposable infrastructure. The healthy case checked at minutes 2, 4, 6, 8
  and 10 and reached 100% after the authorized decision. The breach confirmed
  zero exposure and experiment end. Missing evidence left a request pending.
- FR-004 / SC-003: Studio Web rendered loaded current and historical mockups
  and their own pins. The Resolved control sent the expected HTTP request and
  rendered success and refusal independently.
- FR-005 / SC-004: focused integration passed 40 tests in eight files, and the
  browser pool captures for Build status, Releases and Closing the Pilot were
  reviewed. The December 15 Pilot count refers to the independent run on
  `7faa5e0`. The full integration suite remains for the merge queue.

No unmet scope or constitution exception was found.

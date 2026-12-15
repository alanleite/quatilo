# Artifact analysis: metrics provider

## Round 1

Dispatched 2026-12-12T14:00:50Z. Sol (`ses_d957144b8ffe330oll35mj1PiD`) started 14:01:10Z and finished 14:01:28Z. Sonnet (`ses_d957144b5ffenKtsPQKYfjIkDw`) reported 14:01:11Z for both times.

| Scope | Severity | Finding | Decision |
| ----- | -------- | ------- | -------- |
| In scope | High | No clock channel to a child process | Fixed by a declared scenario file carrying simulated time. |
| In scope | Medium | Missing and unknown output encoding unspecified | Fixed as failed provider invocation mapped to hold. |
| In scope | Medium | Fast fake test and real-host wording conflict | Fixed: fast fake directly, packaged providers through integration host. |
| In scope | Medium | Window validation wording conflicts with foundation | Fixed: foundation validates; test refusal. |
| In scope | Medium | Workspace unchanged lacks proof | Fixed with read-only fixture and workspace comparison task. |
| In scope | Medium | Foundation checklist note outdated | Fixed after inspecting PR #85. |
| In scope | Low | Zero, duplicate and no-network tests not explicit | Added test tasks. |

Both reviewers raised the encoding issue; other findings were from Sonnet. A full check passed in 17.6 seconds before round 2.

## Round 2

Dispatched 2026-12-12T14:02:55Z. Sol (`ses_d956f61c7ffeVOTfWwsE0aXTC2`) started 14:03:15Z and finished 14:03:39Z. Sonnet (`ses_d956f61bdffeQuImLhk5wIFhHs`) reported 14:03:13Z for both times.

| Scope | Severity | Finding | Decision |
| ----- | -------- | ------- | -------- |
| In scope | High | Fault cases have no fixture encoding | Clarified that a separate test-only fault plugin emits timeout and malformed or mismatched responses; unknown is an explicit fixture. |
| In scope | High | Simulated time channel for mock and relation to caller time unclear | Specified mock environment fixture, fake parameters and independent caller time. Sol also reported the mock clock ambiguity as medium. |
| In scope | Medium | Provider package and port layout ambiguous | Clarified use of existing CapabilityPlugins port and separate plugin processes. |
| In scope | Medium | Scenario path variable unspecified | Named `METRICS_SCENARIO_FILE` and missing-file hold. |
| In scope | Medium | Manual mutation described as deterministic proof | Rejected: the checklist says a proof requirement exists, not that its mutation is automated; the spec explicitly requires a recorded failing test. |
| In scope | Medium | No tests for observation-only response and error text | Added to T008. |
| In scope | Low | Window refusal code and component ownership implicit | Made explicit. |
| In scope | Low | Retarget PR after base merge | Out of this delivery: neither PR is to be merged now. |
| In scope | Low | Spec names disk simulation and conformance | Rejected: these are explicitly required feature outcomes and existing project terminology. |
| In scope | Low | Docs list incomplete | T013 already requires every outdated page, not a fixed exhaustive list. |

Verdict: continue after corrections. Follow-ups: none; no remaining blocker, high or constitutional exception. The shared cross-capability fault harness suggested by Sonnet is out of scope.

## Invariant evidence

On 2026-12-12, temporarily removing the stale and future age checks from
`interpretPlugin`, then running `bun test apps/orchestrator/test/metrics-provider.contract.test.ts`,
made `old or future observations hold` fail with expected `hold`, received `ok`.
The checks were restored and the suite passed.

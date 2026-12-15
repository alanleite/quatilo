# Artifact review

## Round 1

Dispatched 2026-12-12T13:16:01Z. Both reviewers started at 13:16:40Z.

| Reviewer | Session | Finished | Findings |
| -------- | ------- | -------- | -------- |
| openai/gpt-6.1-sol | `ses_d959a03ddffeJHku8hCB1hgqOi` | 13:17:05Z | 2 high, 3 medium |
| claude-agent/sonnet | `ses_d959a03d2ffena6L5NmxxwfNYS` | 13:16:40Z | 2 high, 7 medium, 2 low |

Accepted: request/response correlation, reconciliation by operation id, process framing, architecture allowlist, amendment of scripts-only rule, non-secret reason codes, clean-environment rules, manifest validation, outcome uncertainty, test coverage, acceptance scenario and offline fixture. The artifacts were updated accordingly; the next review checks their completeness.

The request to remove the external `decisoes.md` is rejected: it is a private research record explicitly requested by the goal, not English site documentation. T010 now names the affected repository guidance and workspace contract. Filesystem and network sandboxing remain explicitly out of scope. A cap on concurrent calls is outside the requested scope; the response size is covered by T007.

Verdict: fix and run round 2.

## Round 2

Dispatched 2026-12-12T13:18:43Z.

| Reviewer | Session | Started | Finished | Findings |
| -------- | ------- | ------- | -------- | -------- |
| openai/gpt-6.1-sol | `ses_d9597d1bbffeEGlUXA0A80xcAj` | 13:19:04Z | 13:19:30Z | 1 high, 2 medium |
| claude-agent/sonnet | `ses_d9597d1b9ffeweQYiCCNJoev4j` | 13:19:03Z | 13:19:03Z | 2 high, 9 medium, 5 low |

The shared high finding concerns effect verification; the second high concerns failure classification and uncertain effects. Both are recorded as constitution exceptions pending the maintainer in T013–T014. The review time is the timestamp each reviewer reported.

Other in-scope issues: define per-operation reconciliation; explicitly reap timed-out processes; specify reserved variables and environment limits; distinguish receipt in the environment from filesystem access; clarify adapter-only process tests; keep business logic outside contracts; name the product concepts and docs affected. Address these in the implementation and its documentation without expanding scope. A real compiled bundle's subprocess executable is not proven by this plan and must not be claimed without evidence.

Verdict: continue with follow-ups T013–T014; no further review round.

During implementation, the effect-value comparison and fixed result codes were added to the domain and contract. T013–T014 remain recorded for the maintainer's review of the original exceptions.

## Code review, round 1

Dispatched 2026-12-12T13:50:12Z against merge base `19aa8a1af13adbf4ae5bd6fe98aed4855cf8e340` and the working tree.

| Reviewer | Session | Started | Finished | Findings |
| -------- | ------- | ------- | -------- | -------- |
| openai/gpt-6.1-sol | `ses_d957aed48ffee4gaflPsS1Q6Wb` | 13:50:37Z | 13:51:22Z | 3 medium |
| claude-agent/sonnet | `ses_d957aed44ffe56EAPi2cew7mXV` | 13:50:37Z | 13:52:21Z | 2 medium and test/documentation gaps |

Accepted and fixed: inverted metric windows, effect-value checks in conformance, contract table fields, provider process completion and cleanup, two-provider environment test, and the quickstart's fixture and mutation evidence. The reviewer withdrew the proposed correction to T011 after reading the private-record explanation. T012 is the delivery task and remains pending until the PR is opened. T013–T014 retain the original review exceptions, with their implementation fixes recorded above for the maintainer.

Out of scope: filesystem and network confinement, compiled-distribution support, vendor-specific providers, rate limiting and package signing. The single supplied request in the generic kit is a limit of the base kit; each capability's richer conformance suite belongs to that capability's PR.

Verdict: pass after the in-scope medium and low fixes; no additional model review round.

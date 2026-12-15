# Specification analysis

Artifact review dispatched 2026-12-12T14:00:22Z against the feature artifacts.

| Reviewer | Session | Started | Finished | Findings |
| -------- | ------- | ------- | -------- | -------- |
| openai/gpt-6.1-sol | ses_d95717d30ffeGC8OOA75FVwjiG | 14:00:56Z | 14:01:16Z | None |
| claude-agent/sonnet | ses_d95717d28ffedbs0D8N6Ih9chD | 14:00:56Z | 14:02:03Z | Seven medium, six low |

Verdict: pass; no blocker or high finding. Mechanical corrections align the tasks and design with the existing spec.

| ID | Scope | Severity | Decision |
| -- | ----- | -------- | -------- |
| 1 | In scope | Medium | Add extra-directive host test to T013. |
| 2 | In scope | Medium | Clarify superseded replay in model, contract and T010. |
| 3 | In scope | Medium | Put transitions in domain and leave composition to main. |
| 4 | In scope | Medium | Remove unused Orchestrator decision and test comparison in the shared suite. |
| 5 | In scope | Medium | Specify test-only failing plugins in T013. |
| 6 | In scope | Medium | Specify provider state-folder variable and disposable test folders. |
| 7 | In scope | Medium | Specify invariant mutation targets, focused tests and temporary-copy cleanup. |
| 8 | In scope | Low | Update stale references to base opening. |
| 9 | Rejected | Low | Legacy claims were verified by reading both cited files of the earlier prototype before the review. |
| 10 | In scope | Low | Add absent and wrong-target cases and cite base startup tests. |
| 11 | In scope | Low | Document fail-closed lock recovery and test it. |
| 12 | In scope | Low | Add terminology to the existing architecture documentation task. |
| 13 | In scope | Low | Clarify test-first order inside each task. |

The review's retention, lock-clearing tool and automatic proof proposals are outside scope and recorded as follow-ups T021–T023. No outstanding in-scope blocker or high.

## Review round 1: code review

Scope: `git diff 19aa8a1af13adbf4ae5bd6fe98aed4855cf8e340`, including foundation PR #85 and this capability.

| Reviewer | Session | Dispatched | Started | Finished | Findings |
| -------- | ------- | ---------- | ------- | -------- | -------- |
| openai/gpt-6.1-sol | ses_d954fef62ffefxcHRQchtxh7h2 | 14:37:09Z | 14:37:35Z | 14:38:32Z | Two medium |
| claude-agent/sonnet | ses_d954fef58ffeo62ZcO2oJVVFWu | 14:37:09Z | 14:37:35Z | 14:37:35Z | One medium, three low; reviewer reported partial reading |

| ID | Scope | Severity | Finding and decision |
| -- | ----- | -------- | -------------------- |
| C1 | In scope | Medium | Superseded observation lacked coverage; added it to the suite for all three providers. Found by both reviewers. |
| C2 | In scope | Medium | Observation freshness lacked a controllable-clock assertion; added it to the suite for all three providers. Found by gpt-6.1-sol. |
| C3 | In scope | Medium | A killed writer can leave a lock. Reject the proposed unlocked read: it could observe an old state during a concurrent write and incorrectly confirm it. The spec permits an unreconciled outcome to remain unknown, and the plan and architecture already document operator-assisted fail-closed recovery. Found by sonnet. |
| C4 | In scope | Low | Do not swallow lock removal failures: that would report success despite broken cleanup. Found by sonnet. |
| C5 | In scope | Low | The obligation to compare an observation with the original percentage already appears in `contracts/flags.md`; no change. Found by sonnet. |
| C6 | Out of scope | | Durable `fsync` and lock retry/backoff are recorded as follow-ups T024 and T025. Found by sonnet. Retention and lock recovery were already recorded in T021 and T022. |

The lead requested completion because the sonnet review was partial. Sonnet continued at 14:43:37Z but again listed unread files; the authorized fallback `openai/gpt-6.1-terra`, session `ses_d9548d4d5ffe9EvutyfZGslmNF`, completed the read list and full diff from 14:45:28Z to 14:45:47Z. Sonnet's incomplete continuation created an unauthorized temporary diff outside the repository; it did not change the repository.

| ID | Scope | Severity | Finding and decision |
| -- | ----- | -------- | -------------------- |
| C7 | In scope | High | A lost state file is mistaken for initialization and can permit conflicting reuse of an operation ID. The fix needs an initialization marker or explicit initialization, a new mechanism beyond the review fix limit. The lead accepted documenting this simulation-only limitation and T026 as `needs decision`; it is not a production flag service. Found by fallback. |
| C8 | In scope | Medium | The original mutation proof tested a superseded observation, not repeated effects. Added explicit replay state tests and mutation checks for both provider domains. Found by fallback and sonnet. |
| C9 | In scope | Medium | The mock's pure transition lacked a fast conformance run. Added the same suite using its in-memory domain wrapper. Found by sonnet. |
| C10 | Rejected | Medium | Architecture intentionally describes the final design in the present tense; Status explicitly says launch fact recording is not built. Found by sonnet. |
| C11 | In scope | Low | Relative state paths could write into the workspace. Both providers now refuse relative paths; the operator remains responsible for choosing an absolute path outside the workspace. Found by sonnet. |
| C12 | In scope | Low | Added fractional exposure through both real provider processes. Found by sonnet. |
| C13 | Rejected | Low | Contention is deterministically tested with an existing lock, and interrupted-write residue is checked for both providers. Found by sonnet. |
| C14 | Out of scope | | Compiled-bundle plugin verification is a foundation limitation; the remaining lock, retention and durability proposals are already in T021–T025. Found by sonnet. |

Verdict: continue with follow-up T026, as decided by the lead. The two simulations must not be used as production flag services. The full fallback review did not identify another blocker or high.

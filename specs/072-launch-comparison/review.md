# Spec Kit review

## Artifact round 1

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d8808b08bffeOKPpxQzMVjpZxJ` | 04:30:17 | 04:30:28 | 04:31:03 | None |
| `claude-agent/sonnet` | `ses_d8808b089ffehn39cxvLRxcx3o` | 04:30:17 | 04:30:28 | 04:31:45 | Two high, seven medium, four low, three out-of-scope notes |

| Scope | Severity | Finding | Decision |
| --- | --- | --- | --- |
| In scope | High | Guardrail rules and pending effect behavior were under-specified after a 100% request. | Keep service-wide checks active until terminal; group checks take precedence before a promotion request but cannot use new windows as fixed-split evidence once a promotion might be applied. A service hold preserves ownership and pauses unissued promotion work. |
| In scope | High | Unknown promotion had no visible escalation or independent alert behavior. | Preserve the existing held request, ID-based recheck and independent group-breach alert; do not invent an override for an unsettled provider action. |
| In scope | Medium | Result freshness, stale decisions, and healthy checks around authorization were ambiguous. | Re-observe the reviewed window before requesting the effect. A matching result and healthy check preserve authorization; changed or invalid evidence requires a new request. |
| In scope | Medium | A person's disable during promotion was unspecified. | Use the same reconcile-before-off rule as protection. |
| In scope | Medium | Version compatibility, bounded evidence, documentation and meaningful replay tests were missing from tasks. | Keep version one and fail closed on unsupported reads. Allowlist evidence, name the affected pages and add restart, old-state and waiting-competitor cases. |
| In scope | Low | Signed delta, negative and non-finite results, operation ID distinctions and policy source references were incomplete. | State the signed delta, test finite cases and overflow, distinguish IDs and point to the approved rollout contract. |
| Out of scope |  | Reminders and completion notifications. | T010–T011. Relative lift and confidence are already excluded and remain excluded. |

Verdict: clarify the existing lifecycle and run one extra artifact round.

## Artifact round 2

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d8805378affeyCmbVmwKk35Px2` | 04:34:03 | 04:34:17 | 04:34:45 | None |
| `claude-agent/sonnet` | `ses_d8805377fffeuNnz9vX2VlIc7g` | 04:34:03 | 04:34:15 | 04:34:50 | Five medium, one low, additional test suggestions |

The contract now defines exact result equality, service-only checks after the promotion request, the exit from a service hold and how Studio shows a disable awaiting reconciliation. The tasks name those regressions and define terminology before implementation. Studio and the Orchestrator's complementary role checks remain as implemented in the durable launch controller: Studio checks the caller and records their roles, and the Orchestrator checks those recorded roles against the current workspace declaration. No component calls the other.

An operator override for permanently unknown exposure is outside this slice and overlaps T017 in spec 071. Configuring holdouts is already excluded.

Verdict: pass; no blocker or high findings.

## Code round 1

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d87f358c7ffeKZAwfJWJ2yDJ3b` | 04:53:40 | 04:53:47 | 04:55:03 | None |
| `claude-agent/sonnet` | `ses_d87f3482cffeQZi6eJ7xbUSGP6` | 04:53:40 | 04:53:51 | 04:56:09 | Four low |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | In scope | Low | Missing comparison window reports a rollout-file failure. | `apps/orchestrator/src/app/watch-launches.ts`, `verifyPromotion` | Sonnet | Give the two holds distinct reasons. |
| C2 | In scope | Low | An empty promotion note sent directly as a fact is called a stale request. | `apps/orchestrator/src/app/managed-launch.ts`, `decide` | Sonnet | Report the missing note separately; retain the independent eligibility and role checks. |
| C3 | In scope | Low | Retry after an effect known not to have been sent needs a regression. | `apps/orchestrator/src/domain/managed-launch.ts`, `applyLaunchChoice` | Sonnet | Pin the existing decision identity in the domain test. The watcher still requires fresh matching comparison and protection. |
| C4 | In scope | Low | Terminal promotion omits confirmation that the deployment stayed in place. | `apps/studio-web/src/adapters/page/screens/Launch.tsx` | Sonnet | Show the same deployment note for both terminal paths. |
| C5 | Out of scope |  | Override indefinitely unknown effects, add a decision reminder, or send a completion notification. | `contracts/comparison.md`, `tasks.md` | Sonnet | Already tracked as 071 T017 and 072 T010–T011. |
| C6 | In scope | Low | Re-measurement of invalid comparisons allegedly needs a person's recheck. | `apps/orchestrator/src/app/watch-launches.ts`, `observeProtection` | Sonnet | Rejected: a healthy scheduled protection check can recover the unavailable comparison. A person can also request a recheck. |

Verdict: pass. No new follow-ups.

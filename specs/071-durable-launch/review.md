# Spec Kit review

## Round 1: Artifact review

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d884e0ae8ffeQMpMFV93SzX2cE` | 03:14:34 | 03:14:47 | 03:15:10 | One high, one medium |
| `claude-agent/sonnet` | `ses_d884e0ae4ffeQD4cQux4IatwGk` | 03:14:34 | 03:14:44 | 03:16:06 | Seven medium, seven low, two observations outside scope |

| Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- |
| In scope | High | Independent areas could use the same provider resources. | `contracts/controller.md`, FR-003 | Both | Explicitly serialize ownership of the flag/environment and experiment under the same durable claim. |
| In scope | Medium | Archive eligibility omitted pending and active launch work. | `plan.md`, FR-009 | Sol | Extend the existing artifact-lock guard across admission and nonterminal launch. |
| In scope | Medium | The admitting execution's roles and the Orchestrator's recheck were implicit. | FR-009, `data-model.md` | Sonnet | Name the current restart roles and require both checks against the current request. |
| In scope | Medium | Historical admissions lacked an acceptance scenario. | US1, T004 | Sonnet | Test catch-up, identity and clock start on confirmed exposure. |
| In scope | Medium | The restart-safe test clock was underspecified. | `plan.md`, T010 | Sonnet | Use a fixture-only launcher and a clock file that survives the process restart; no product switch. |
| In scope | Medium | Active stages and the state after a service handoff were implicit. | `contracts/controller.md` | Sonnet | Define which stages are held and keep the area until a valid recheck or confirmed disable. |
| In scope | Medium | The new person decision lacked an actor and producer database guard. | T001 | Sonnet | Apply the existing Studio-only person-fact pattern in an ordered migration. |
| In scope | Low | The artifact set did not spell out the required doc updates, check continuity, window, fact names and recorded approval. | T001, T005, T011, FR-004, `contracts/controller.md`, `spec.md` | Sonnet | Make each explicit and link to Studio for its visibility contract. |
| In scope | Low | The quickstart is an outline. | `quickstart.md` | Sonnet | Leave the runnable commands and proof to T010, which already requires them before delivery. |
| Out of scope |  | Define a way to release an area while protected treatment still awaits comparison; isolate service-wide readings between experiments. | US2, US3 | Sonnet | T013–T014. |

Verdict: fix and run round 2. The corrections document required isolation, prerequisites and safeguards for the approved behavior; they do not add a new product action.

## Round 2: Artifact review

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d884a26e9ffeJ3SeLtDDA9m726` | 03:18:49 | 03:19:00 | 03:19:23 | None |
| `claude-agent/sonnet` | `ses_d884a26e8ffeGB68NdVcQZweqD` | 03:18:49 | 03:18:59 | 03:21:27 | Four medium, twelve low, two out of scope |

The consolidated decisions group overlapping findings. FR-004 and the controller contract now define rechecks from the last verified boundary. The contract also clarifies service handoff scope, FIFO through provider conflicts, policy snapshots, no new exposure during a service hold, archived catch-up, flag/end terminal criteria, freshness, and retry after a decision rejection. The spec and tasks identify owners and required terminology, fact lists and demonstration evidence. The test clock stays in the disposable integration harness. T015–T016 record the out-of-scope proposals.

Verdict: pass; no blocker or high finding.

## Code round 1

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d8822f628ffeGDT9B0TIyU7J0R` | 04:01:35 | 04:01:46 | 04:04:01 | One high, one medium |
| `claude-agent/sonnet` | `ses_d8822f623ffeALxt3u0o3SlcrX` | 04:01:35 | 04:01:45 | 04:03:58 | Two medium, three low, three out of scope |

| Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- |
| In scope | High | Competing admissions and ownership release were not exercised through the real watcher. | `orchestrator-store.contract.ts`, integration demo | Sol | Persist and reload a claim; exercise live area and flag waits, restart, confirmed protection and the next claim. |
| In scope | Medium | Notes with a NUL or unpaired surrogate could reach JSONB. | `apps/studio/src/domain/api.ts` | Sol | Apply the existing PostgreSQL string validation and test malformed input. |
| In scope | Medium | Decision and handoff cases needed stronger fast checks. | `apps/orchestrator/test/app/managed-launch.test.ts` | Sonnet | Test stale, role, archive, duplicate, manual handoff and valid recheck. The disposable Studio API suite already verifies archive, role-aware list and decision refusal. |
| Needs decision | Medium | A lost intent can be observed as unknown indefinitely. | `apps/orchestrator/src/app/watch-launches.ts` | Sonnet | T017. Existing provider contracts give no authoritative not-applied answer for all effects. Retain the hold instead of treating unknown as permission to send. |
| Needs decision | Low | An inconsistent admission can hold the archive gate without a terminal launch. | `apps/studio/src/domain/archive.ts` | Sonnet | T020. Document the fail-closed behavior; recording a disposition requires a separate contract. |
| In scope | Low | Verification and the task list omitted final timings and counts. | `verification.md`, T011 | Sonnet | Record the actual results and close the evidence task. |
| In scope | Low | The launch screen lacked a rendering regression. | `apps/studio-web/test/integration/cycle-page.test.tsx` | Sonnet | Verify how the visible hold, rejected actions and known effects render. |
| Out of scope |  | Repeated alert facts and configuration wait operator guidance. | Alert watcher and area queue | Sonnet | T018–T019. |
| Rejected |  | Revalidate metric identity, anomalies and sample rules a second time in the watcher. | `apps/orchestrator/src/app/watch-launches.ts` | Sonnet | The existing capability boundary already validates these fields, including group identity, before the watcher sees the result. |

Verdict: fix and run code round 2.

## Code round 2

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d881c70f1ffeDL2g6hq9wt477F` | 04:08:43 | 04:08:53 | 04:10:17 | One blocker |
| `claude-agent/sonnet` | `ses_d881c70efffeaoNPjdmsOPvmfP` | 04:08:43 | 04:08:53 | 04:11:51 | Two low, three out of scope |

| Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- |
| In scope | Blocker | Disable and experiment end can finish while a prior target is still unknown, releasing ownership before a delayed targeting success. | `apps/orchestrator/src/domain/managed-launch.ts`, `nextSafetyEffect` and `applyLaunchEffect` | Sol | T021, exception pending maintainer decision under constitution IV and V. A synthetic state check reproduced `protected`, `claimed: false`, `target: unknown`. |
| In scope | Low | A service hold before exposure retained a due time despite having no scheduled work. | `apps/orchestrator/src/domain/managed-launch.ts`, `holdLaunchForService` | Sonnet | Preserve the scheduled check when present; otherwise clear the due time. Added a fast regression. |
| In scope | Low | The contract could be clearer about service holds across environments. | `contracts/controller.md`, Protection and decisions | Sonnet | Document the current service-wide scope in the same terms as FR-007. |
| Out of scope |  | Consider closing a launch whose experiment never started, reducing the public reading projection, and an operator path for configuration holds. | Protective effects, Studio projection and queue | Sonnet | T022–T023; configuration holds are already T019. |

Verdict at the end of round 2: continue with follow-ups. T021 was recorded as a constitution exception pending the decision below.

The lead approved correcting T021 in this PR and authorized one review round on that correction. T021 is now an ordinary implementation task: reconcile requested or unknown startup effects before protective effects, and retain the claim while the provider outcome is unknown.

## Approved T021 correction review

| Model | Session | Dispatched (UTC) | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_d881398c6ffebnwTeqD6a2K40S` | 04:18:23 | 04:18:34 | 04:19:03 | None |
| `claude-agent/sonnet` | `ses_d881398c4ffezB64MhU8y9dGGt` | 04:18:23 | 04:18:33 | 04:19:16 | One medium, four low, two out-of-scope notes |

- Both reviewers confirmed that an unsettled startup effect is observed by its original ID, a late confirmation stays in protection, recheck cannot restart exposure, and the claim survives until confirmed off and end.
- T017 already covers a provider that can never distinguish an unapplied effect from an in-flight effect. Preexisting no-experiment handling is T022. An exposure observation window is deliberately not opened for a launch already being protected.
- Reconciliation can receive a definitive failure from the original invocation if protection started while it was in flight. The fast test now covers that answer, unknown configuration and recheck. The disposable test restarts while protection is still waiting for targeting. Keeping recheck in the protecting stage is necessary because no disable effect has been issued yet.

Verdict: pass; T021 is resolved and the PR no longer carries the constitution exception.

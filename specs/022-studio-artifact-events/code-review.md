# Code review

## Round 1

Scope: branch diff from `db7f08238e6d68de9c9f1d9b85581cac81c1625c` through `6e0d204`; intent and deployment context are in [spec.md](spec.md). The maintainer chose the two OpenAI reviewers for this feature.

| Reviewer | Session | Dispatched | Started | Finished |
| --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_da7469d36ffeyA5VbIdH1O4bKS` | 2026-12-09T02:54:09Z | 2026-12-09T02:54:35Z | 2026-12-09T02:55:36Z |
| `openai/gpt-6.1-terra` | `ses_da7469d32ffe9hoShPyVDY9Nvm` | 2026-12-09T02:54:09Z | 2026-12-09T02:54:37Z | 2026-12-09T02:54:43Z |

| Finding | Scope | Severity | Decision |
| --- | --- | --- | --- |
| Open event streams continue delivering after token revocation, `apps/studio/src/main.ts`; Sol and Terra | In scope | Blocker | Recheck the token before sending each polled batch and close when revoked or expired; a real Studio process test revokes the token and verifies the stream ends. The test fails when the recheck is removed. |
| Execution projection fields lack exact per-type assertions, `apps/studio/test/domain/artifact-events.test.ts`; Sol | In scope | High | Assert exact public fields for all nine execution and pull-request types. |
| A transient initial history failure prevents the panel from ever reconnecting, `apps/studio-web/src/adapters/page/follow-events.ts`; Terra | In scope | High | Retry network and server failures with the existing delay; retain a clear refusal for client errors. Add a recovery test. |
| Finished flow name missing from timeline, `apps/studio-web/src/domain/artifact-events.ts`; Terra | — | — | Rejected: `flow-run.finished` carries `flow` as a string, as [the API contract](contracts/api.md) and the producer schema specify; the object form belongs to `flow-run.started`. |

Verdict: fix and run round 2 after the complete check. No out-of-scope follow-ups were reported.

## Round 2

Scope: branch diff from `ddeadf19f920155aacd8ce488f2bfb2064b05152` through `c6d124437e54b069f94c48a9c5f6018365a8457f`.

| Reviewer | Session | Dispatched | Started | Finished |
| --- | --- | --- | --- | --- |
| `openai/gpt-6.1-sol` | `ses_da733c79dffeUIxN0LuIgDhG57` | 2026-12-09T03:14:29Z | 2026-12-09T03:15:13Z | 2026-12-09T03:16:21Z |
| `openai/gpt-6.1-terra` | `ses_da733c79affesDcYm7Q5Ednom3` | 2026-12-09T03:14:29Z | 2026-12-09T03:15:10Z | 2026-12-09T03:15:28Z |

| Finding | Scope | Severity | Decision |
| --- | --- | --- | --- |
| Step-end labels omit the attempt, `apps/studio-web/src/domain/artifact-events.ts`; Terra | In scope | Medium | Show the attempt and test repeated starts. The ordered timeline already shows the attempt on each start and keeps all outcomes, so the core data is not lost; the omission makes reading outcomes harder, a secondary display defect rather than the reported high severity. |
| Run IDs with the same first eight characters look alike, `apps/studio-web/src/adapters/page/screens/ArtifactEvents.tsx`; Terra | In scope | Medium | Show the full run ID and test equal prefixes. |
| Architecture port inventory omits `ArtifactEvents`, `docs/architecture/studio.md`; Sol | In scope | Low | Add the port and update the affected workspace's port count. |

Verdict: pass with in-scope medium and low fixes. No out-of-scope follow-ups were reported.

# Code review

## Review round 1: code review of spec 085

Scope: branch changes from `7faa5e04d2c64df1a6a38164fe33f825db032477`,
including the untracked feature files. Deployment context and exclusions
are in [the spec](spec.md). Times are UTC, 2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d873c5d88ffeC5oP1I1w44QtT7` | 08:13:00 | 08:13:38 | 08:14:17 | None |
| Claude | `claude-agent/sonnet` | `ses_d873c5d83ffeCoHZRKAe6rXgNE` | 08:13:00 | 08:13:38 | 08:14:19 | Four low findings and two observations |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | In scope | Low | Gate test does not cover build dependency and explicit shell error propagation | `scripts/ci.test.ts` | Claude | Fix those assertions. The standalone proof also rejected an invalid predecessor identity. |
| C2 | In scope | Low | Separate post-upgrade probe lacks Orchestrator and PostgreSQL checks | `apps/cli/test/integration/release-upgrade-proof.ts` | Claude | Rejected: upgrade success requires supervisor health, which checks every managed unit including the Orchestrator; the old Studio account signs in with PostgreSQL-backed data. The independent web and Runner probes also passed. |
| C3 | In scope | Low | Removed statement may still describe a PostgreSQL check | `docs/contributing/how-we-work.md` | Claude | Rejected: the original `scripts/ci.test.ts` covers step commands only; its three checks do not compare PostgreSQL with Compose. |
| C4 | In scope | Low | Local validator does not recognize the queue setting | `.github/workflows/release.yml` | Claude | Rejected as a workflow defect: GitHub documents job-level `queue: max`. Local actionlint 1.7.12 predates the key and passes with only that diagnostic suppressed. The hosted job has not run. |
| C5 | Out of scope | | Leading-zero IPv4 octets were unverified | `packages/contracts/src/domain/runner/step-request.ts` | Claude | Rejected: a direct schema check refused `10.01.2.3`. |
| C6 | Out of scope | | Additional protection if GitHub serves an older predecessor after a successful queued publication | `.github/workflows/release.yml` | Claude | Needs decision if seen; queued selection already uses a revalidated collection and the publisher verifies the release by ID after publishing. No such miss was observed. |

Verdict: pass. Follow-up from review: T005 (needs decision, `.github/workflows/release.yml`, Claude).

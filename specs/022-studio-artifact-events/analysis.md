# Artifact analysis

## Review round 1

| Reviewer | Model | Session | Dispatched | Started | Finished |
| --- | --- | --- | --- | --- | --- |
| Sol | `openai/gpt-6.1-sol` | `ses_da75de2e1ffeZM48Xp4frfwvZG` | 2026-12-09T02:28:45Z | 2026-12-09T02:29:10Z | 2026-12-09T02:29:35Z |
| Terra | `openai/gpt-6.1-terra` | `ses_da75de2d6ffeIuTMQMhs2RXXLz` | 2026-12-09T02:28:45Z | 2026-12-09T02:29:11Z | 2026-12-09T02:29:23Z |

The maintainer explicitly selected Sol and Terra for this work; the resolver's configured second reviewer is Sonnet, overridden for this request under the model-routing rule for explicit choices.

| Finding | Scope | Severity | Decision |
| --- | --- | --- | --- |
| Event position zero conflicts with empty cursor (`contracts/api.md`, `tasks.md`), Terra | In scope | Medium | Mechanical correction: event order is already positive in `packages/contracts/src/domain/envelope.ts`; state this and test the zero boundary. The suggested silent-loss scenario cannot occur under the existing contract, so high severity is not supported. |
| Git commit versus prohibited content hashes (`contracts/api.md`), Terra | In scope | Medium | Mechanical correction: distinguish Git commit identifiers from content-store hashes. |
| Execution-start lacks the executed artifact version (`contracts/api.md`), Sol | In scope | — | Rejected: `apps/orchestrator/src/domain/facts.ts` emits no artifact-version field and `apps/orchestrator/src/domain/decisions.ts` emits only execution definition version. Studio version events already carry step and version. Fabricating a version or changing the Orchestrator is outside the approved feature. |

**Verdict**: Pass with mechanical corrections. No follow-ups from review.

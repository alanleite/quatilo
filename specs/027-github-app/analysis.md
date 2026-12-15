# Artifact analysis

## Round 1

Dispatched 2026-12-09T15:42:02Z. Sol (`openai/gpt-6.1-sol`, session `ses_da487a736ffewqsxQ0HNWyjf19`) reported no findings. Sonnet (`claude-agent/sonnet`, session `ses_da487a734ffeC6WHefR7HX3Khc`) reported:

- **High, accepted**: the Orchestrator's `quatilo up` configuration source was missing. Clarified it uses the workspace `.env` and added coverage.
- **Medium, accepted**: Orchestrator key placement, 401 cache invalidation, endpoint and SSH tests, stand-in boundary, refresh threshold, test order and cache placement were underspecified. Clarified plan and tasks.
- **Medium, rejected as owned by 026**: review-policy documentation. The plan now states GitHub enforces protection and a refused merge is not blindly retried.
- **Low, accepted**: decimal IDs, package inventory and testing export, no-mode compatibility, exchange retry rule and endpoint limitations were clarified.
- **Low, deferred to implementation evidence**: the stand-in's exact location and the effect of retrying an entire Runner attempt after an unknown push. The contract forbids blind replay; implementation must demonstrate it.
- **Out of scope**: key file mode hardening, control-character filtering and further Git credential-channel hardening. Credential handling remains subject to the in-scope secret-isolation invariant; further hardening is recorded as a follow-up.

The full check after the first-round correction was started after dispatching round 2 rather than before it. This ordering mistake is recorded; its result is not represented as evidence available to round 2.

## Round 2

Dispatched 2026-12-09T15:44:46Z. Sol (`openai/gpt-6.1-sol`, session `ses_da4852113ffeuMBbywV8CJxfSh`) reported one medium finding: local bare Git tests alone do not demonstrate the remote credential channel. Accepted; T006 now requires subprocess credential and redirect evidence.

Sonnet (`claude-agent/sonnet`, session `ses_da4852110ffek76V4P2QbKBKSq`) reported no high or blocker:

- **Medium, accepted**: clarify standalone Runner configuration, loopback and exact GitHub host rules, Git credential channel and redirect tests, task order, refusal test and shared package decision. Plan and tasks clarified.
- **Low, accepted**: clarify key reread, Git authentication failure invalidation and failure caching. Plan clarified.
- **Low, deferred to implementation evidence**: partial publication across repositories and unknown push outcomes remain covered by the existing failure and no-blind-replay requirements, without introducing a new cross-repository transaction guarantee.
- **Out of scope**: additional key permission enforcement, hook hardening beyond existing configuration, and backoff policy. Recorded for decision, not implemented as review scope.

Verdict: pass after in-scope medium and low clarifications. No third round.

## Implementation notes

The initial provider contract, Runner configuration and CodeHost tests were written and observed failing before their implementations. Some later edge cases in T011–T013, including key replacement, rate-limit responses and the container sentinel, were added after the corresponding implementation instead of before it. They passed after being added; the mutation checks in [invariants.md](invariants.md) separately demonstrate that the critical guards can fail.

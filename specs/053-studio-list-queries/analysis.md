# Artifact review

## Round 1

Dispatched 2026-12-13T17:48:32Z: `openai/gpt-6.1-sol` (`ses_d8f7a8124ffemMeDXGhjFhyT3B`) and `claude-agent/sonnet` (`ses_d8f7a8121ffe33aqhYuRSz8DkR`). Both reviewed the frozen feature artifacts.

- High: query cannot apply the shared domain action decision before pagination without a defined bounded strategy (Sonnet). Lead approved bounded batches and short pages with cursor; plan and contract updated.
- Medium: contract lacked wire details (both); expanded contract.
- Medium: signed cursor key and domain layering (Sonnet); lead chose unsigned validated cursors, avoiding a key.
- Medium: timestamp precision, role-file exception, eligibility retry, private titles, lock order, migration grants and contract details (Sonnet); clarified plan, contract and tasks.
- Low: counted updates, stream details, hash tests, document ownership and backfill (Sonnet); clarified or added tests. Existing artifact title is stored by Studio; no input value becomes a title in this feature.

## Round 2

Dispatched 2026-12-13T17:51:46Z: `openai/gpt-6.1-sol` (`ses_d8f77910effeuYGuRjQl1mcQNu`) and `claude-agent/sonnet` (`ses_d8f779107ffeqBEAekl2JE0x9k`). No high or blocker findings.

- Medium: retry after a reaction must remain actionable (Sol); corrected contract and added a test.
- Medium: summary types and states (Sol, Sonnet); documented.
- Medium: mutation coverage, no history, cursor boundaries and docs updates (Sonnet); added explicit tasks.
- Medium: stored title source (Sonnet); confirmed existing column and documented it.
- Medium: stream resource cap or shared poller (Sonnet): additional mechanism outside this plan; T023 is a needs-decision follow-up. Per-tick orchestration remains testable without a domain timer.
- Low: stale expired-cursor wording, latest-run and pinned names, browser fetch (Sonnet); corrected.
- Low: strict length bounds (Sonnet): implementation must reject malformed input; exact limits can be documented with the implementation.

Verdict: pass with the mechanical corrections above and T023 as a follow-up. No further model review round at this point.

## Code review, round 1

Dispatched 2026-12-13T18:34:12Z. Scope: the diff from `d686badd457bca719a478fbd08cbc11a3c89c6af` through the working tree, against these feature artifacts. The same closed read list and brief went to both reviewers.

| Reviewer | Session | Started | Finished | Findings |
| -------- | ------- | ------- | -------- | -------- |
| `openai/gpt-6.1-sol` | `ses_d8f5050b0ffeXT8T2aEc74HpfS` | Not reported | 18:35:57 UTC | Three medium test gaps |
| `claude-agent/sonnet` | `ses_d8f5050a6ffencY9llpxlmsHY9` | 18:34:53 UTC | 18:38:49 UTC | Two medium and several low; completed initially omitted artifact reads in a follow-up |

- Medium, Sol and Sonnet: initial-read race and revocation during a pending change lacked barriers. Accepted; PostgreSQL locks now synchronize both races, and removing the pre-send check makes the revocation test fail.
- Medium, Sol: shared candidate contract did not exercise flow, step, current input/reaction, pinned names or updated-since. Accepted; the shared fake/PostgreSQL contract now covers them.
- Medium, Sonnet: failed-round retry eligibility. Contract wording corrected: `retryRound` accepts any signed-in person. Role restrictions apply to open-step reactions.
- Medium, Sonnet: evidence for check and screenshot not recorded. Accepted; added to `evidence.md` and final checks remain required.
- Low, Sonnet: heartbeat could exceed exactly 15 seconds. Accepted as a documentation correction: it is about 15 seconds, as with the existing stream.
- Low, Sonnet: action-availability parity, contention measurement and pre-send mutation proof. Accepted; added tests and measured two-writer timing, without claiming production throughput.
- Low, Sonnet: migration location. Rejected as a reason to add another location: `architecture:check` refused the first placement outside the workspace layout; it is a Studio-owned adapter imported by the existing migration registry.
- Out of scope, Sonnet: shared-row write contention/deadlock risk and per-connection polling capacity. The polling limit is T023; multi-artifact lock ordering is T024 below. No new mechanism added during review.

Verdict: pass after the in-scope corrections. Sol did not report a start time; this is a reporting limitation, not evidence that the review did not run.

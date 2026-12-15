# Artifact review: round 1

Reviewers: `openai/gpt-6.1-sol` (2026-12-12T14:01:02Z–14:01:30Z) and `claude-agent/sonnet` (2026-12-12T14:01:01Z; finish time reported identically). Dispatched 2026-12-12T14:00:47Z. Scope: feature artifacts, with the shared project rule read list.

- High, Sonnet: deterministic provider time lacked a transport. Fixed by declaring `ALERTS_TIME` in the plan and contract.
- Medium, both: disk corruption and interrupted sends lacked explicit tests. Added to T005.
- Medium, Sonnet: conflicting reuse was ambiguous. Clarified `unknown`, preserving the original.
- Medium, Sonnet: freshness rules and fault injection were unclear. Added boundary and injected-wrapper behavior.
- Medium, Sonnet: concurrent sends and unsafe keys were unspecified. Planned hashed keys, exclusive creation and tests.
- Medium, Sonnet: retry policy beyond reconciliation. Deferred to the launch PR; this spec prohibits blind retries.
- Medium, Sonnet: mutation evidence should be a lasting regression guard. The project requires an actual broken-behavior test and restored code; T009 follows that rule, not a mandatory mutation framework.
- Low, Sonnet: simulation labeling and no-network proof. The spec labels all providers as simulations; the implementation and its docs must preserve that distinction. T006 requires no network.
- Low, Sonnet: implementation terms in spec, suite location, whitespace, stacked branch. The feature directly concerns these providers and the already-decided contract. Suite placement is conditional on project boundaries; the foundation schema defines nonempty strings; the requested PR targets the base branch.

Verdict: fix and run round 2 after `bun run check`.

## Round 2

Dispatched 2026-12-12T14:03:08Z. `openai/gpt-6.1-sol` reported no findings (14:03:23Z–14:03:41Z). `claude-agent/sonnet` (14:03:22Z–14:04:01Z) found a high-severity ambiguity: an unknown conflict followed by observation can falsely confirm another message. Recorded as constitution exception T016; no further artifact review round is allowed. Other findings: define key and state path, distinguish host dispatch, make fake route and no-network proof explicit, and cover partial writes. These remain implementation and verification tasks under the existing scope. Simulated time is configured, not a real clock. Verdict: continue with follow-up.

## Code review, round 1

Dispatched 2026-12-12T14:44:50Z. `openai/gpt-6.1-sol` (14:45:11Z–14:45:49Z) and `claude-agent/sonnet` (14:45:11Z–14:46:00Z) found the same high-severity message reconciliation ambiguity already recorded as T016. A message-bound observation or a persistent conflict marker would add a mechanism outside the review fix limit; the exception remains for the maintainer.

- Medium, Sol: a response lost after an effect and replay were not exercised. Added a test wrapper that loses the response after persisting and verifies reconciliation after restart.
- Medium, Sol: a duplicate-file mutation did not prove exclusive writes. Replaced it with a mutation of `wx` to `w`, and added a test that observes whether replay writes the existing effect.
- Medium, Sonnet: freshness documentation named the caller's time rather than the host's Clock after the response. Corrected the artifacts.
- Low, Sonnet: mutation proof did not require the intended test to fail or run the integration baseline; corrected both. The quickstart now accurately names the fake's conflict mutation.
- Out of scope, Sonnet: stronger network-confinement proof, recovery of truncated records, changing the foundation's observe contract, and a more realistic independent service mock. The process is trusted and the implementations are simulations; T017 records the service mock question.

Verdict: continue with T016 and T017; the high-severity exception requires the maintainer's decision. No claim of confirmed real alert delivery.

## Code review, round 2

Dispatched 2026-12-12T14:52:32Z. `openai/gpt-6.1-sol` (14:52:49Z–14:53:42Z) and `claude-agent/sonnet` (14:52:48Z–14:53:26Z) confirmed the same high-severity exception T016. The proposed persistent conflict marker adds a mechanism outside the review fix limit; no third review round runs. Sonnet also found low-severity gaps in conflict assertions and mutation breadth; these were strengthened to check the exact hold and mutate pending, failed, and both providers' exclusive writes. Concurrent replay permits either confirmation or a safe hold. Out-of-scope proposals are T017–T020. The second round's accepted high-severity finding remains an exception pending the maintainer's decision.

## Invariant evidence

`bun scripts/prove-alerts-invariants.ts` passed on 2026-12-12: the unmodified fast and integration baselines passed, and six mutations were rejected by their intended tests: accepting unknown, pending or failed; ignoring a conflicting operation in the fake; and changing exclusive writes to overwrites in each disk-backed simulator. The script restored each file.

## T016: lead decision

The lead chose content-bound operation identity without changing the base contract. The pure domain derives an operation identifier from alert ID and message digest; a separate adapter computes SHA-256 over the JSON-encoded message. The launch implementation must use both when replaying facts and issuing sends and observations. A caller that supplies arbitrary identifiers or mismatches digest and message bypasses this policy: the foundation host does not enforce it. Tests cover reproducibility and different-message observation on all three providers. This resolves the ambiguity for callers following the required derivation, not for arbitrary raw plugin invocations.

The correction was reviewed by `openai/gpt-6.1-sol` and `claude-agent/sonnet` on 2026-12-12. Both confirmed that the derivation is deterministic and that enforcement and an end-to-end replay test are deferred to the launch PR. T021 records that obligation. The digest adapter test belongs in integration because fast tests cannot import adapters.

## Independent mock review

Dispatched 2026-12-12T17:12:37Z to `openai/gpt-6.1-sol` (17:12:49Z–17:13:17Z) and `claude-agent/sonnet` (17:12:49Z–17:13:05Z). The first identified contradictory duplicate records that could falsely confirm delivery and an insufficient lost-response effect count; both were fixed with validation and regression tests. The second identified safe indefinite holds on an orphaned lock or torn log; T019 records recovery as a follow-up and the quickstart states the limit. Input validation is enforced by the foundation host before dispatch; malformed raw protocol calls are outside the trusted-host boundary. A regular concurrent-send test verifies one log event; no separate lock mutation was added. T018 covers the source-only no-network check. One user-requested code review round was run.

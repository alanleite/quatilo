# Launch facts and scenario traces

This is the Phase A design. Phase B defines exact versioned event schemas in `packages/contracts` after reconciling the final five capability interfaces.

## Event families

Each fact has the existing event envelope and identifies the launch and approved policy version. The payload must carry enough validated, non-secret data to replay its corresponding decision.

- `launch.started`: policy snapshot and launch identity.
- `launch.observed`: capability, operation, target, observation and observation time, or a typed unavailable/unknown result.
- `launch.decision-made`: the next action, observation, hold, protection or completion decision, the triggering fact identities and the Clock instant used to compare the provider's observation time for freshness.
- `launch.action-requested`: capability, operation, target and stable operation id, committed before the provider call.
- `launch.action-observed`: operation id and the verified outcome or uncertainty.
- `launch.person-requested`: reason and launch identity, separate from any alert delivery.
- `launch.finished`: final state when the policy's required actions are confirmed.

An action request is a recorded intent, not proof it happened. A lost or invalid response leaves its effect uncertain; the next operation is an observation using the same identity. If it cannot be reconciled, the run holds and records a person request. A duplicate fact cannot enqueue another effect. All time and ids are supplied by ports and recorded in the facts.

Every dispatch re-verifies the recorded policy's approval; a mismatched version cannot advance. A person request is deduplicated for the same hold, and the hold is not automatically released. A breach cannot finish while flag disable or rollback is unconfirmed; alert failure or uncertainty is recorded separately and keeps the person-request hold.

The Orchestrator's launch-specific transaction lock serializes deciding and
recording an intent. After commit, the controller checks the latest intent and
recorded holds before dispatching an advancing action. Alert, flag disable and
rollback remain eligible after a later hold or intent. A provider call can
still race a later hold; reconciliation must use the same operation identity
and never blindly resend.

Each metric window starts no earlier than the confirmed exposure of its stage.
Replay retains every stage observation; any valid recorded breach takes
priority over stale or newer healthy evidence. Without a breach, a missing or
stale latest observation holds. Alert operation identity binds the launch,
breach reason, alert ID and message digest.

## Required traces

- **Healthy**: start; configure and observe experiment; request and observe deploy; request and observe each configured flag stage; observe healthy metrics and record each advance; reach and verify 100%; finish. The exact sequence uses the example policy, not a universal fixed rollout.
- **Threshold breached**: start, experiment and deploy; observe metric over the configured threshold; record disable/rollback decision; request and observe alert, flag disable and rollback. Alert failure or uncertainty is separately recorded and requests a person; it does not prevent independent safety actions.
- **Metric absent**: start, experiment and deploy; record the unavailable required metric; record hold and person request; do not advance exposure or record successful completion.

Replay reads these facts only, verifies decision inputs and reproduces state and decisions without invoking providers. Integration tests list actual fact sequences and explicitly cover duplicate facts, interrupted requests and unknown outcomes.

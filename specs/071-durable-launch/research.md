# Research: Durable launch with protection

## Scoped protection

Checked on 2026-12-15: [LaunchDarkly's flag toggle](https://launchdarkly.com/docs/home/flags/toggle.md) documents a feature circuit breaker without redeploying the application. [GrowthBook feature status](https://docs.growthbook.io/features.md) documents disabling a flag and serving the fallback independently of targeting. This motivates shutting off only the affected flag. Confirming its off state before ending the experiment, verifying alert delivery separately and requiring a person to decide any service reversal are Quatilo rules, not claims about automatic vendor behavior.

## Fixed assignment and evidence

The [provider research in spec 059](../059-real-launch/research.md) records the market references for deterministic assignment and fixed split. Keep that split and targeting, use the existing `observeEvidence` shape for both group and service metrics, and never infer a group value or sample from an aggregate. The comparison delivery will add product-metric results, not an alternate source of protection evidence.

## Durable work with existing boundaries

The admission already exists atomically with merge completion. A separate named reader, existing fact log and launch store provide recovery without a new broker or a second merge workflow. A stored due time is the scheduling authority; a process sleep wakes the watcher but is not a clock for the launch. A scheduled effect is recorded before transmission, so an unanswered call can be observed by identity after a restart.

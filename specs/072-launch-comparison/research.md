# Research: Launch A/B comparison

## Results and decision

[Statsig's results guide](https://docs.statsig.com/experiments/interpreting-results/read-results.md) describes comparing the test group against control per metric and distinguishes absolute from relative changes. [GrowthBook's experiment guide](https://docs.growthbook.io/experiments.md) describes stable assignment, sample sizing and analysis over an experiment. [Statsig's monitoring guide](https://docs.statsig.com/experiments/monitor.md) separates diagnostic health checks from interpreting results. These support the simplest result view: the two approved groups side by side, counted samples, the measurement window, a signed difference with no special zero-baseline case, and the approved decision criteria. Quatilo does not compute significance or a winner.

[Statsig distinguishes stopping enrollment from deciding to ship a variant](https://docs.statsig.com/experiments/ending/stop-assignments.md). Quatilo keeps the experiment's approved split and protective checks in place while waiting for a decision. The human promotion and disable paths only use the existing flag and experiment boundaries.

## Alternatives and compatibility

Prefer an operation-specific read for product results through the experiments capability, as the approved architecture specifies. General protection reads remain on the metrics capability and never determine the product result. Reuse the host's identity, sample, anomaly and clock validation. Keep capability version one: an existing provider can load, but an unsupported operation or legacy response cannot authorize promotion. Keep completed pre-comparison launches readable, and resume eligible waiting launches from their already-confirmed exposure and stored minimum window.

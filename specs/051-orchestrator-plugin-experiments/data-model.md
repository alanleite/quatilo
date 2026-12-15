# Data model: experiments

- **Experiment.name**: nonempty stable string; identity of one experiment.
- **Experiment.variants**: ordered list of at least two distinct nonempty stable names. Identical order and names define the same allocation configuration.
- **Assignment.subject**: nonempty stable subject string; no subject assignment is persisted by the simulator.
- **Assignment.variant**: one member of the independently known configured variants; the returned ordered configuration must match that known configuration.
- **ConfigurationOperation.id**: globally unique nonempty identifier bound to the original experiment and ordered variants; identical replay is idempotent, conflicting reuse is refused or held.
- **ConfigurationOperation.state**: pending, applied, failed or unknown as the final foundation contract permits; only a validated applied state is success.
- **Observation.observedAt**: valid UTC timestamp supplied by the provider; compared against the host's injected post-response clock and caller-supplied maximum age. Future or stale observations hold.

An applied operation points to the resulting experiment configuration. A configure with a new operation id replaces the current configuration while retaining the earlier operation's result for observation. Observing an unknown identifier cannot create it. An uncertain dispatch stays potentially applied until reconciliation establishes its outcome; no configuration of that experiment proceeds from uncertainty.

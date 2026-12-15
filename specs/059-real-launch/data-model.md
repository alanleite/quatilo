# Data model: Launch capability evidence

The semantic contract is in [contracts/capabilities.md](contracts/capabilities.md); exported schemas define the exact wire shapes.

- **ResourceQuery**: capability, stable resource name and environment; metrics also include service. The answer distinguishes present, absent and unknown and carries its observation time.
- **ExperimentConfiguration**: experiment, exactly two distinct variants, fixed allocation adding to 100, flag and treatment variant belonging to the variants. Operation identity covers every field.
- **FlagTargeting**: flag, environment, experiment and treatment variant. A confirmation must repeat the whole target.
- **MetricObservation**: metric, service, environment, ordered time window, optional experiment and variant as a pair, finite value, sample count, per-requested-rule anomaly status, source and observation time. An enriched request explicitly requests evidence and carries the approved minimum sample count even for service-wide readings; the host rejects a sample count below that minimum. Each requested rule is confirmed `clear`, `detected` or `unknown`; only `clear` with the minimum sample is sufficient. The provider does not decide launch behavior.

Legacy observations remain usable for legacy calls. A new enriched request requires its corresponding enriched response and must not accept an old response that omits group or evidence.

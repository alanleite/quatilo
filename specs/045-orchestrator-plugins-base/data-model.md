# Data model

- Registry: version 1 and unique capability entries, each with installed package name, exact contract version, declared environment variable names and a positive timeout.
- Provider manifest: capability and contract version, supplied by the installed package and validated on startup.
- Request: operation, operation-specific data and a stable operation id for effects.
- Observation: explicit state and observation time; metric observations carry stable name, window, value and source.
- Outcome: a validated value, or a hold/refusal with a fixed non-secret reason code and whether an effect may have happened; provider-controlled diagnostics are never included. Missing, unknown, late and malformed observations never count as successful.
- Providers are selected by the workspace operator. Their environment is constructed afresh from declared names; process isolation does not confine files or network.

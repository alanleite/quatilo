# Research: Resolve a stopped execution

The current Orchestrator stores stopped runs and emits their reason, while
Studio's activity projection omits that reason. Studio's restart decision
currently reads the asynchronous projection before locking the artifact:
resolution must instead check the authoritative facts inside its transaction
to reject concurrent duplicates.

The Orchestrator owns the run state and must process the person's fact before
the artifact is released. Archive must also account for this pending fact.
The `/v1` filter belongs before pagination so matches cannot be missed.

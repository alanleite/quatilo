# Data model

Both `resource-check` and `external-merge` use `execution-rollout.wait-changed` with a non-null `pending`. The watcher keeps the same wait fact across repeated failed resource checks and emits a new fact on recovery, a later hold, or a transition to external-merge. A request names the current fact by causation. The Orchestrator rechecks the hold under the existing run lock. Acknowledgement sets the run to `cancelled`; Studio projects it as `resolved` from `execution-run.resolved`. The original wait and request remain in history. A null `pending` means the run recovered.

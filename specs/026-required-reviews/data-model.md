# Data model

- A pull request observation carries a review decision: none, approved, required or changes requested; an unknown or inconsistent response is unreachable, never an approval.
- A merge keeps a persisted start of the active review pause and accumulated paused duration, so polling and process restarts do not reset its remaining timeout. The pause remains active while any unmerged PR awaits review. An unknown observation preserves the last known pause state and never permits merge; when that state was paused, unknown time remains paused.
- Review wait transitions are recorded against the execution; execution or step end clears the displayed wait. The client does not treat old waits as current.
- Runner's existing `run.pull-request-ready` carries the service, pull request number and URL, with the flow run in its envelope; it does not carry the artifact, repository or execution run. Studio resolves the artifact from the flow run and projects only fields safe to show.

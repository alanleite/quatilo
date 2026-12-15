# Data model: Readable artifact activity

The existing `ArtifactEvent` is an ordered event with a position, type, time and artifact; optional projected fields depend on type. No API field changes.

- An execution view is keyed by `executionRun`, which also joins its execution-step and PR events. It uses a name only from its start event. Runs with the same name, or with no name, show a short identifier; a missing name is explicitly unknown. It has latest observed run status, per-step latest observed attempt and outcome, and observed pull requests.
- Latest means highest recorded position, not timestamp. A step's higher attempt supersedes a lower one; a late end of an older attempt cannot overwrite it.
- A timeline section uses the event's existing `flowRun` and flow step, retaining global recorded order by grouping adjacent events in contiguous sections. A flow-only event retains its flow, a flow-and-step event has both, and an event with no flow has a generic section. A flow's label comes from its start event; if absent, it is marked unknown with a distinct short identifier. Studio flow-step events are distinct from execution-step events; no inferred relationship joins the two.
- Times come from the event; invalid times remain explicitly unknown and future times show as just now. Relative age receives the current time as input and refreshes on the next render.
- A PR link is shown only when its parsed URL has the `http:` or `https:` scheme; invalid, relative, non-string and other schemes show a plain PR label. A new tab uses `noreferrer`.

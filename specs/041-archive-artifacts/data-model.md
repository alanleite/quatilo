# Data model: Archive safety

## Existing data

- Studio's artifact row contains the archive person and time, plus `current_flow_run`. V0's constraint prevents those archive fields from being set while `current_flow_run` is set.
- A work item records its artifact and one of `waiting`, `claimed`, `completed` or `given-up`. A Runner result and its queue transition are committed together.
- An execution run has an artifact and state. `going` can include a merge with an external effect; `stopped` holds the artifact for a person in the current Orchestrator.
- Reader positions indicate which facts have been applied by a consumer. Runner facts associate with the work item through `caused_by` rather than the artifact field.

## Migration requirements

The first ordered post-V0 migration removes only the V0 constraint that forbids an archived artifact with a current flow run. The paired archive time/person constraint remains. The migration also adds the minimum cross-component access needed for the Orchestrator's locked archive-column check. It must not modify V0's baseline files or existing application rows. Migration history records the new version and checksum.

On a fresh installation, V0 and the new migration apply in order. On a populated V0 installation, `quatilo up` applies the new migration and preserves existing data.

## State transitions to prove

- Active and idle → archived; a flow waiting for a person remains unchanged.
- Active with admitted, queued, running or unconsumed work → archive refused.
- Archived → active on unarchive; all other actions refuse or make no artifact change.
- Concurrent admission and archive → at most one transition wins unless admission has no remaining work before the archive decision.

A stopped execution continues to hold admitted work and blocks archive until it no longer holds the artifact. Results already admitted are not silently discarded.

# Research: Readable artifact activity

- Decision: Derive views from the existing ordered event history. The current `EventState` already retains it and the stream deduplicates by position. A separate data source or event is unnecessary.
- Decision: Group flow events by `flowRun`, map names from flow-start events, and group execution events by `executionRun`. Missing start events keep unknown names instead of assuming relationships.
- Decision: Reuse the existing React kit and format a readable UTC time plus relative age. A supplied clock keeps decisions deterministic.
- Prototype: `bun -e` calling `describeArtifactEvent` with the actual projected flow object returned `Flow  finished`, confirming the existing description treats the object as text and needs correction. Studio's projection in `apps/studio/src/domain/artifact-events.ts` identifies available fields.

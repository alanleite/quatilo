# Research: Studio artifact lists

- The current `listArtifacts` calls `readArtifact` on every row and holds shared locks; neither a limit after that work nor filtering in a client solves the scaling problem.
- The current artifact stream polls per artifact and does not revalidate its token. The activity stream validates tokens, but its asynchronous allowlist cannot be assumed to cover every list change.
- A transactionally incremented singleton revision provides commit-consistent invalidation; sequences or `MAX(id)` alone can lose visibility of late commits. One shared row trades write contention for correctness.
- Current roles come from workspace files. A fresh query reads them, but changing the files alone does not update artifacts or send a signal. This is a documented limit and follow-up.
- `updatedSince` is a filter, not a lossless change log. Preexisting artifact timestamps require conservative migration backfill.
- The lead chose an unsigned opaque cursor containing position and normalized filters. A modified valid position changes only where an already-authorized read starts; it is not a security boundary. Invalid format or mismatched filters is refused.
- Migration uses the existing ordered migration mechanism; the baseline schema checksum must not be altered.

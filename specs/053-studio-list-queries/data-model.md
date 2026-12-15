# Data model: Studio artifact lists

- Artifact update time: non-null time, initialized conservatively on migration and advanced transactionally on Studio changes; role-file changes excluded. An update timestamp cannot move backwards.
- Collection revision: one persistent nonnegative monotonic counter, advanced in each transaction that changes Studio artifact state; no update on rollback.
- Query: archive selection, flow, step, needs-me, updated-since, limit and cursor; step requires flow, default limit 50, maximum 100.
- Cursor: format version, normalized filters, exact stored creation time and ID; validated for structure and query identity, not signed. No history or secrets. Preserve database timestamp precision including microseconds when comparing the keyset.
- Summary: ID, title from the existing artifact title column, creator, creation/update times, archive metadata, current or latest flow and its current step/state/version. It never includes inputs, comments or hashes. Names come from the run's pinned flow copy.

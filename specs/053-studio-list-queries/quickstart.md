# Quickstart: verification

1. Exercise the versioned list on mixed archived and active artifacts, tied creation times, multiple pages and each filter; test invalid and mismatched cursors.
2. Exercise required inputs, roles, past reactions, failed rounds and role file changes, including the documented absence of a signal for the last case.
3. Use synchronization barriers to make a change during initial read and during a disconnected interval; verify rereads. Test token revocation, expiration, cancellation, transaction rollback and signal coalescing.
4. Run port contracts against fake and PostgreSQL, including migration and old data backfill; run `bun run check`, `bun run check:fast` and the queued full integration suite.
5. Demonstrate that existing unversioned consumers and Studio Web still work without migration.

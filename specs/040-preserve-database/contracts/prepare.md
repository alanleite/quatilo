# Schema preparation contract

- An empty installation database gets V0 and its history atomically.
- A valid V0 or migration history is checked before pending migrations run in order.
- A database that cannot be recognized is refused without modifying data or roles.
- Concurrent preparations serialize; failure rolls back the active transaction.
- Migrations run in transactions and must use transaction-compatible SQL.
  `quatilo up` declares coordination for its own PostgreSQL before starting its
  services. On a separately managed shared database, preparation refuses pending
  migrations unless the operator supplies `--coordinated` after coordinating all
  other services.
- `quatilo up` reports preparation errors and starts no application services on failure.
- A future `quatilo upgrade` uses the same preparation after local service stop and
  before candidate startup; it stops on unknown shared-database coordination and
  never assumes an older binary can use a committed new schema.

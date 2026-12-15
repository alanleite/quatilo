# Data model

- **Baseline V0**: ordered files listed in `schemaFiles`, with a checksum over
  their names and contents, frozen after this feature. It is recorded only after
  all files apply successfully.
- **Migration**: ordered immutable name, SQL and checksum; this release has none.
- **History**: V0 followed by the exact prefix of known migrations. Duplicate,
  missing, reordered, changed, malformed and newer records are refused. Records
  commit in the same transaction as their SQL.
- **Empty target**: no `quatilo` schema and no user-created schema, relation,
  function, type or extension; PostgreSQL system objects and an empty `public`
  schema are allowed. Existing Quatilo roles are not changed: the initialization
  refuses them because their credentials may belong to another installation. The
  operator provisions a new PostgreSQL cluster and volume outside Quatilo.
- **Unknown database**: an existing `quatilo` schema without valid history, or a
  database that is not an empty target; refusal occurs before changing roles or data.

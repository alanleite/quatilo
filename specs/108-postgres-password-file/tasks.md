# Tasks: PostgreSQL's superuser password in a private file

- [x] T001 Container arguments with `POSTGRES_PASSWORD_FILE` and a read-only mount, and the inspect reader, in `apps/cli/src/domain/state.ts`
- [x] T002 `Docker` port, adapter, fake and contract: `passwordFile`, `postgresSetup`, `stop`, `start`, `rename`
- [x] T003 `quatilo up` and `quatilo install` write `postgres-password` (0600) and mount it
- [x] T004 Upgrade step `adoptPasswordFile` and its composition, called by `db-prepare --coordinated --existing`
- [x] T005 Fast tests for the arguments, the inspect reader, `up` and the upgrade step with its restore paths
- [x] T006 Integration checks of `docker inspect` and `ps` in the Docker contract, the disposable bundle test and the release upgrade proof
- [x] T007 Distribution and Build status
- [ ] T008 Run `bun run check` and the integration suites on the integrated release branch (by the integration session)

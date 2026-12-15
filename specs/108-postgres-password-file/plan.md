# Implementation Plan: PostgreSQL's superuser password in a private file

**Branch**: `108-postgres-password-file` | **Spec**: [spec.md](spec.md)

## Summary

The CLI writes `postgres-password` (0600) in the data folder and starts PostgreSQL with `POSTGRES_PASSWORD_FILE=/run/secrets/postgres-password` and a read-only bind mount. The candidate's `db-prepare --coordinated --existing` recreates an earlier installation's container to read the file.

## Technical Context

Bun and TypeScript in `apps/cli`; Docker through its command line; the official `postgres:17.6` image. Follows `docs/architecture/code.md` and `docs/architecture/decisions.md`.

## Design

- `apps/cli/src/domain/state.ts`: `postgresRunArguments` builds the `docker run` arguments (`--mount type=bind,...,readonly`, which fails when Docker cannot see the source instead of creating a folder) and refuses a path a mount cannot name safely; `postgresSetupOf` reads `docker container inspect` into the image ID and the password file, if the container reads one.
- `Docker` port: `startPostgres` takes `passwordFile` instead of a password; new `postgresSetup`, `stop`, `start` and `rename`. Real adapter, fake and contract updated.
- `apps/cli/src/app/up.ts`: writes the file through `Files.writeSecret` before starting the container; install uses the same path.
- `apps/cli/src/app/password-file.ts`: `adoptPasswordFile` keeps a container that reads the file; otherwise writes the file, stops the container, renames it `<name>-legacy`, starts a new one from the same image ID on the same volume, removes the earlier one when the new one is ready, or puts the earlier one back.
- `apps/cli/src/main.ts`: `adoptInstallationPasswordFile` composes it for an installation found from the candidate's `versions` folder, checking `installation.json`, `state.json` and the superuser URL; `scripts/db-prepare.ts` calls it with `--coordinated --existing` before preparing the schema, and fails the migration when the step does not finish.
- The preceding release orchestrates the upgrade unchanged: its container check before the dump still passes, and its rollback finds the recreated container by name, running on the same port and volume.

## Tests

- Fast: `apps/cli/test/postgres-run.test.ts`, `apps/cli/test/password-file.test.ts`, `apps/cli/test/up.test.ts`, the Docker contract on the fake.
- Integration: the Docker contract on real Docker and a test that PostgreSQL reads the file with `docker inspect` and `ps` clean; `installed-release.test.ts` checks the file and both commands after install, recreates the container the earlier way before the first upgrade, and checks again after the upgrade and after the failed-migration rollback; `release-upgrade-proof.ts` checks after upgrading from the preceding published release. `QUATILO_TEST_BIND_ROOT` names another parent for disposable folders when Docker's virtual machine does not share `/tmp`.

## Constitution Check

Pure decisions in the domain, effects behind ports, no classes; docs updated in Distribution and Build status.

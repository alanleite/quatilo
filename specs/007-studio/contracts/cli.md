# Contract: the commands

## `quatilo`

Run from the repository with `bun run quatilo <command>`.

```text
quatilo up --workspace <folder> --credentials <folder> [--data <folder>] [--port <n>] [--database-port <n>] [--web-port <n>] [--web-host <address>]
quatilo user add <username> [--data <folder>]
quatilo user password <username> [--data <folder>]
```

- `--data`: the data folder, `~/.quatilo` by default. `up` creates it, with `state.json` (mode 600), `runner.json` and `runs/`.
- `--port`: Studio's port on `127.0.0.1`, 4310 by default. `--database-port`: PostgreSQL's, 55433 by default.
- `--web-port` and `--web-host`: where the Studio web app listens, `127.0.0.1:4320` by default; `up` starts it after Studio and the Runner and prints its address, a wildcard host as `127.0.0.1` (added by [spec 008](../../008-studio-web/contracts/cli.md)).
- `up` checks, before starting anything, that the folders exist, that the workspace has `.opencode/.gitignore`, that Docker answers and that the Runner's pinned image is on the machine. It prints Studio's address once both processes run.
- `up` exits 2 before starting anything when the container it would start already exists or a port it needs is in use.
- `user add` and `user password` read the password at a prompt that hides it when standard input is a terminal, and otherwise from the first line of standard input; never from an argument. It has 8 to 1024 characters. Leaving the prompt with Ctrl-C or Ctrl-D changes nothing and exits 2.
- `user password` replaces the password of an existing account and ends every session token the account holds, whatever the account's place in `teams/` (added by [spec 010](../../010-user-password/spec.md)).

| Exit code | `up` | `user add` | `user password` |
| --------- | ---- | ---------- | --------------- |
| 0 | Stopped by SIGINT or SIGTERM, everything it started stopped | The account was created | The password was replaced and the account's tokens ended |
| 1 | Studio, the Runner or PostgreSQL stopped on its own; the others were stopped | A defect, such as the database not answering | A defect; when it comes after the password was replaced, running the command again ends the tokens |
| 2 | Invalid arguments or prerequisites; nothing started | Invalid arguments, a password outside the rule, a username not in `teams/`, an existing account, or no `state.json` | Invalid arguments, a password outside the rule, an unknown account, or no `state.json` |

## Studio's own commands

```text
studio serve --workspace <folder> [--port <n>]
studio user-add <username> --workspace <folder>
studio user-password <username> --workspace <folder>
```

Run as `bun apps/studio/src/main.ts …`, with `DATABASE_URL` naming Studio's database user. `serve` exits 0 on SIGINT or SIGTERM, 1 on a defect and 2 on invalid arguments, workspace or `DATABASE_URL`. `user-add` and `user-password` follow the table above.

## `bun run db:recreate`

`bun scripts/db-recreate.ts [--if-changed]`, with `DATABASE_URL` naming a superuser. It creates `quatilo_owner`, `quatilo_studio` and `quatilo_components` when missing, sets the two login passwords from `QUATILO_STUDIO_PASSWORD` and `QUATILO_COMPONENTS_PASSWORD` (default: the role's name), and recreates the schema; with `--if-changed`, only when the checksum of the SQL files differs from the one it stored on the schema.

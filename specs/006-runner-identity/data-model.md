# Data model: Runner identity and cleanup at start

## Runner identity (`apps/runner/src/domain/identity.ts`)

| Field | Type | Rule |
| ----- | ---- | ---- |
| `name` | string | `^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$`; from the configuration's `name`, or the hostname's first label lowercased |
| `instance` | string | A new UUID each time a process starts |

- **Owner**: the identity plus `command`, `serve` or `run-step`: who started a run container or a run folder.
- **Claimer**: the string the Runner gives the queue, `<name>/<instance>`; parsed back with `holderOf(claimer)`, which gives `null` for anything that does not parse.
- **Actor**: `{ kind: "component", id: "runner/<name>" }`.

## Configuration (`apps/runner/src/domain/config.ts`)

One optional field is added:

| Field | Type | Default |
| ----- | ---- | ------- |
| `name` | string matching the name rule | the hostname's first label, lowercased |

The default is resolved in `main.ts`, which reads the hostname and calls `runnerName(config.name, hostname)`; only an absent `name` falls back to the hostname, so `name: ""` is refused, not replaced. A refusal exits 2 like any configuration problem.

## Work queue (`packages/work-queue/sql/schema.sql`)

`quatilo.work_attempts` gains one column:

| Column | Type | Rule |
| ------ | ---- | ---- |
| `claimed_by` | `text` | Set by the claim that creates the attempt, never changed; `null` only on attempts claimed before this change; a check refuses an empty string |

Domain types (`packages/work-queue/src/domain/lease.ts`):

- `AttemptRow.claimedBy: string | null`.
- `decideClaim(locked, { leaseMs, attemptLimit, claimer })`: the new attempt row has `claimedBy: claimer`; an attempt ended as `lease-expired` keeps its own.
- `ExpiredAttempt.claimedBy: string | null`: who held the attempt that ran out.
- `AttemptEnd.claimedBy: string | null`, in the list of every attempt when an item ends.
- `claimWork` refuses an empty `claimer` as a defect.

Upgrading a database that keeps its data, such as staging, which is never recreated without the maintainer, before any Runner of this change starts on it (a Runner of this change fails every claim without the column; a Runner from before keeps working with it, leaving `claimed_by` null). The pull request states this step for the maintainer:

```sql
alter table quatilo.work_attempts
  add column claimed_by text check (claimed_by <> '');
```

## Runner facts (`packages/contracts/src/domain/types/run-events.ts`)

Every Runner fact, version 1 unchanged:

- `actor.id`: `runner/<name>` of the Runner that records it (was `runner`).

`run.attempt-ended`, version 1, compatible additions:

| Field | Type | When |
| ----- | ---- | ---- |
| `holder` | optional `{ name, instance }` | The Runner that held the ended attempt; the recorder itself for `ending: "result"`, the earlier claimer for `ending: "lease-expired"`; absent when the queue does not know it |
| `attempts[].holder` | optional `{ name, instance }` | The Runner that held each attempt, when the item completed or was given up |

## Container labels (`apps/runner/src/domain/container-spec.ts`)

| Label | Value |
| ----- | ----- |
| `quatilo.runner` | the name (was `1`) |
| `quatilo.runner.instance` | the instance |
| `quatilo.runner.command` | `serve` or `run-step` |
| `quatilo.run` | `<runId>-<attempt>`, unchanged |

`leftoverLabels(name)` = `{ "quatilo.runner": name, "quatilo.runner.command": "serve" }`.

## Run folder marker (`apps/runner/src/adapters/disk-run-folders.ts`)

`<runsFolder>/<runId>-<attempt>/runner.json`: `{ "name": …, "instance": …, "command": … }`, written right after the folder is created. A leftover for an owner is a folder whose marker has the owner's name and command. The folder's root is never mounted; only `artifacts/`, `input/input.json` and `output/` are.

## Cleanup at start (`apps/runner/src/app/clean-up.ts`)

```text
runner serve
  validate arguments and configuration        exit 2 on a problem
  resolve the name (configuration or hostname) exit 2 on a problem
  NameLocks.hold(name) on /tmp                 taken or failed: exit 2
  report name and instance on standard error
  cleanUp(owner = { name, instance, command: "serve" })
    Containers.listLabelled(leftoverLabels(name)) → remove each → list(name) must be empty
    RunFolders.leftovers() → removeLeftover each
    report each removal and each failure on standard error
  wait for PostgreSQL, then serve as before
```

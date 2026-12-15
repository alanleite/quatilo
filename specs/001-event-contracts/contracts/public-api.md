# Interface Contract: `@quatilo/contracts`

What the package exposes to Studio, the Orchestrator and the Runner, and the command-line interface of the export. Shapes are defined in `../data-model.md`.

## Entry point: `packages/contracts/src/index.ts`

The package's `package.json` maps its root to this file (`"exports": { ".": "./src/index.ts" }`), so components import it as `@quatilo/contracts`.

| Export | Kind | Contract |
|--------|------|----------|
| `readEvent(input: unknown)` | function | Returns `{ ok: true, event }` with the event in the current version of its type (read form), or `{ ok: false, refusal }`. Never throws for any input, including `null`, arrays and primitives. |
| `validateEventForWrite(input: unknown)` | function | Returns `{ ok: true, event }` (written form, current version only) or `{ ok: false, refusal }`. Never throws. |
| `eventTypes` | value | Read-only list of production types: `type`, `kind`, `owner`, `currentVersion`, versions. Exactly `plan.approved` and `session.run`. |
| `CurrentEvent`, `WrittenEvent` | types | Discriminated unions on `type` of the read and written forms of each production type's current version. |
| `Refusal`, `RefusalCategory` | types | As in `data-model.md` (Refusal). |
| `Producer`, `ActorKind`, `EventKind` | types | The closed sets in `data-model.md`. |

Not exported from the entry point: `defineEventType`, `createRegistry` and the export helpers. Tests and the export script import them from their modules, so components cannot register types at run time.

## Export command

```text
bun packages/contracts/scripts/export-schemas.ts [--check] [--dir <path>]
```

| Mode | Behavior | Exit code |
|------|----------|-----------|
| default | Writes one file per production type and version to `<path>` (default `packages/contracts/schemas`), removes stale files there whose names match `<type>.v<number>.json` (other files are left alone and reported as `extra` by `--check`), and prints each written file | 0 |
| `--check` | Writes nothing. Prints `changed: <file>`, `missing: <file>` and `extra: <file>` for each difference, plus the command to fix it | 0 when identical, 1 otherwise |

Root scripts: `bun run contracts:export` and `bun run contracts:check`. `bun run check` and `bun run check:fast` run `contracts:check`.

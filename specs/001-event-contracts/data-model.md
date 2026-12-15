# Data Model: Event Contracts

There is no storage in this feature: these are the shapes the contracts validate. The decisions behind them are in `research.md` (R4 to R8).

## Envelope

| Field | Rule | Written form | Read form |
|-------|------|--------------|-----------|
| `order` | positive safe integer, assigned at storage | must be absent | required |
| `id` | UUID | required | required |
| `type` | registered type name, exact match | required | required |
| `version` | positive integer registered for the type | required, equal to the current version | required |
| `time` | ISO 8601 instant with `Z` or an offset | required | required |
| `producer` | `studio`, `orchestrator` or `runner`; must equal the type's owner | required | required |
| `actor` | object `{ kind, id }`, no other keys | required | required |
| `actor.kind` | `person`, `component` or `agent-session`; narrowed per type | required | required |
| `actor.id` | non-empty string | required | required |
| `artifact` | non-empty string | required when the type requires it, otherwise optional | same |
| `artifactVersion` | non-empty string | required when the type requires it, otherwise optional | same |
| `flowRun` | non-empty string | required when the type requires it, otherwise optional | same |
| `causedBy` | UUID of another event | required when the type requires it, otherwise optional | same |
| `payload` | object validated by the type and version's payload schema; a missing or non-object payload is an invalid payload, not an invalid envelope | required | required |

Any other key at the top level or inside `actor` is refused (strict objects).

## Event type

| Field | Rule |
|-------|------|
| `type` | unique name; facts in the past tense, work in the imperative |
| `kind` | `fact` or `work` |
| `owner` | one producer: `studio`, `orchestrator` or `runner` |
| `envelope.requires` | subset of `artifact`, `artifactVersion`, `flowRun`, `causedBy` |
| `envelope.actorKinds` | optional subset of the actor kinds; when absent, all kinds are allowed |
| `versions` | contiguous 1..N, each with a strict payload schema; N is the current version |
| `converters` | one per version `n < N`, from the payload of `n` to the payload of `n+1` |

## Registered production types

| Type | Kind | Owner | Required envelope fields | Actor kinds | Current version | Payload v1 |
|------|------|-------|--------------------------|-------------|-----------------|------------|
| `plan.approved` | fact | `studio` | `artifact`, `artifactVersion` | `person` | 1 | `{}` (strict, no fields) |
| `session.run` | work | `orchestrator` | `flowRun` | all | 1 | `{ instructions: non-empty string }` (strict) |

## Refusal

| Field | Rule |
|-------|------|
| `category` | `unknown-type`, `unknown-version`, `invalid-envelope` or `invalid-payload` |
| `id` | present when the input's `id` is a string |
| `type` | present when the input's `type` is a string |
| `version` | present when the input's `version` is an integer |
| `issues` | non-empty list of `{ path, message }`; `path` names the offending field (for example `actor.kind`, `payload.instructions`, `order`); `type` for an unknown type and `version` for an unknown version |
| `conversion` | present only for conversion failures: `{ from, to }` |

## Exported schema file

| Field | Rule |
|-------|------|
| file name | `<type>.v<version>.json` in `packages/contracts/schemas/` |
| content | JSON Schema draft 2020-12 of the read form, titled `<type> v<version>`, two-space indent, trailing newline |
| set | exactly one file per registered production type and version; no other files. The export removes only stale files named `<type>.v<number>.json` |

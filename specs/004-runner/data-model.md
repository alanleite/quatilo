# Data Model: The First Runner

The Runner has no database. Its data is the step request, the configuration, the result and the evidence, which are files, and the values its pure domain decides on. The JSON shapes of the files are on the page (`docs/architecture/runner.md`) and in [contracts/cli.md](./contracts/cli.md); this document lists the domain's types and rules. Every type is `readonly`.

## StepRequest

The page's step request, validated by a strict Zod schema (research R8) that lives in `packages/contracts` with the result's, so Studio validates the same files; the Runner adds only the checks that depend on its configuration, such as the timeout ceiling.

| Field | Rule |
| ----- | ---- |
| `runId` | Safe name: `^[a-z0-9][a-z0-9-]{0,63}$` |
| `attempt` | Positive integer |
| `session.instructions` | Non-empty string |
| `session.skill` | Safe name |
| `session.model` | `provider/model`: two non-empty parts split at the first `/` |
| `session.contextLimit` | Positive integer |
| `session.timeoutSeconds` | Positive integer, at most the configuration's `timeoutCeilingSeconds` |
| `artifacts[].name` | Safe name, unique in the request |
| `artifacts[].version` | Positive integer |
| `artifacts[].files[].path` | Relative, segments split by `/`, none empty, `.` or `..`, no backslash or control character; unique in its artifact, also ignoring letter case; no path is a folder of another path in the same artifact, such as `a` and `a/b.txt`, also ignoring letter case |
| `artifacts[].files[].hash` | `^sha256:[0-9a-f]{64}$` |
| `input` | Any JSON value or `null` |
| `expectFields` | Boolean |

`validateRequest(raw, config)` returns the request or a `RequestRefused` with every problem found (FR-004, FR-006).

## RunnerConfig

The page's configuration, a strict Zod schema with defaults: `image`, `runsFolder` and `credentialsFolder` required; `timeoutCeilingSeconds` 3600, `cpus` 2, `memoryMiB` 4096, `processLimit` 512, `runsAtOnce` 2, `stopGraceSeconds` 10, `unreachableGraceSeconds` 30. Paths must be absolute. `validateConfig(raw)` returns the config or a `ConfigRefused`.

## RunName and RunLayout

- `runName(request)`: `<runId>-<attempt>`, the run folder's name; the container's name is `quatilo-run-<runId>-<attempt>`.
- `runLayout(request)`: the files to write in the run folder, with `output/` created so the session's user can write it (its mode follows what the proof finds about the user, T014), each `{ path, source }` where `source` is a content hash or the input JSON, with `artifacts/<name>/<path>` and `input/input.json`, plus the empty `output/files/`.

## ContainerSpec

Built by `containerSpec(request, config, runFolderPath, workspacePath)` (FR-012 to FR-014):

| Field | Value |
| ----- | ----- |
| `name` | `quatilo-run-<runId>-<attempt>` |
| `labels` | `quatilo.runner=1`, `quatilo.run=<runId>-<attempt>` |
| `image` | `config.image`, never pulled |
| `mounts` | `<run>/artifacts` → `/run/artifacts` ro; workspace → `/run/workspace` ro; `<run>/input/input.json` → `/run/input/input.json` ro; `<run>/output` → `/run/output` rw; `config.credentialsFolder` → `/run/secrets/ai-providers` ro |
| `readOnlyRoot` | `true` |
| `tmpfs` | `/tmp` and OpenCode's data and home folders, as the proof finds them |
| `capDrop` | `ALL`; `noNewPrivileges` `true` |
| `limits` | `cpus`, `memoryMiB` (swap equal to memory, so no swap), `processLimit` |
| `port` | OpenCode's server port, published on `127.0.0.1` only, host port chosen by Docker |
| Paths | Every host path in a mount is absolute and holds no comma, so it cannot add a mount option; `validateConfig` and `containerSpec` refuse one that does |
| `user` | Set only if the proof shows the official image runs as non-root without a derived image (spec PoC-04) |

## Observation and Snapshot

What the use case saw, the only input of the outcome decision (FR-030):

- `Snapshot`: `{ complete: boolean, main: "idle" | "busy" | "error" | "unknown", sessions: [{ id, parentId, active }], undelivered: number, runningJobs: number, pending: [{ kind: "permission" | "question", sessionId, requestId }] }`: every pending permission request and every question to the person, both refused (FR-023). `isFinished(snapshot)` is research R4; `main: "error"` ends the wait instead, as research R4 says.
- `Observation`: one value per phase, each with its result or `unknown`: `contentCheck` (`ok`, `missing`, `mismatch`, `storeFailed`), `folderWrite` (`ok`, `failed`), `image` (`present`, `missing`, `unknown` when Docker does not answer), `containerStart` (`started`, `failed`), `ready` (`ready`, `never`), `send` (`sent`, `arrived`, `notArrived`, `unknown`), `end` (`finished`, `error`, `timeout`, `cancelled`, `containerExited`, `oomKilled`, `unreachable`), `stop` (`stopped`, `failed`), `evidence` (`stored`, `storeFailed`, `unreadable`), `removal` (`gone`, `notGone`, `unknown`), `output` (`collected`, `invalid`, `readFailed`, `storeFailed`, `skipped`), plus the list of failures in the order they were met.

## Outcome

`decideOutcome(observation)` returns `{ outcome, diagnostic }` from the page's closed list, with the precedence of FR-031: `container-not-removed`, then `cancelled`, then the first failure met. It returns `succeeded` only when no failure was met, `end` is `finished`, the last snapshot is finished, `removal` is `gone` and `output` is `collected`; every other combination, `unknown` included, gives `failed` or `lost`.

| Failure met | Outcome | Diagnostic |
| ----------- | ------- | ---------- |
| `contentCheck: missing` | `failed` | `content-missing` |
| `contentCheck: mismatch` | `failed` | `content-mismatch` |
| `folderWrite: failed`, `contentCheck: storeFailed`, `evidence: storeFailed`, `output: readFailed` or `storeFailed` | `failed` | `runner-failed` |
| `image: missing` | `failed` | `image-missing` |
| `image: unknown`, `containerStart: failed`, `ready: never`, `end: containerExited` | `failed` | `container-failed` |
| `end: oomKilled` | `failed` | `out-of-memory` |
| `send: unknown` | `lost` | `prompt-unconfirmed` |
| `end: unreachable` | `lost` | `session-unreachable` |
| `end: timeout` | `failed` | `timeout` |
| `end: error` | `failed` | `session-error` |
| `output: invalid` | `failed` | `output-invalid` |
| `end: cancelled` | `interrupted` | `cancelled` |
| `removal: notGone` or `unknown` | `lost` | `container-not-removed` |

## OutputEntry and Output

- `OutputEntry`: what the RunFolders adapter lists without following links: `output/` and `output/files/` themselves, `output/fields.json` when present, and every entry under `output/files/`, each `{ path, kind: "file" | "folder" | "other", size }`. A link, a device or a pipe is `other`.
- `decideOutput(entries, expectFields)`: `invalid` when `output/` or `output/files/` is not a folder, when the request expects fields and `output/fields.json` exists and is not a file (when it does not expect fields, the entry is ignored and never read), or when any entry under `output/files/` is `other`; otherwise the files to hash, in path order. Empty folders produce nothing. The adapter reads a file only after this decision, and opens it without following links (CI-005).
- `fields(raw, expectFields)`: the parsed object, or `null` when not expected, missing, not JSON or not an object (FR-028).

## Usage and Evidence

- `SessionRecord`: `{ id, parentId, agent, model, messages, usage: { inputTokens, outputTokens } | null, failed, answersWithoutTokens }`, or the id in `unreadable`. `failed` is OpenCode's report that the session ended in failure and `answersWithoutTokens` counts the assistant messages without token counts; with them the domain applies poc-report.md decision 7: a session that failed with zero tokens, or has an answer without counts, did not report its usage.
- `sumUsage(records, unreadable)`: the sum, or `null` when any record's usage is `null` or any session is unreadable; never a zero for a missing count.
- `evidenceDocument(request, records, unreadable)`: research R10; `null` when no session was read.

## Result

`buildResult(request, decision, output, usage, evidenceHash, durationMs)`: the page's result; `output` only when the outcome is `succeeded`.

## RunEvent

Research R11: `{ id, time, runId, attempt, type, ...details }`.

## Place

A held place under the limit: `{ index }`, released when the run ends or the process dies (research R5). Taking one returns the place or `cancelled`.

## Lifecycle

```mermaid
stateDiagram-v2
  [*] --> Validating
  Validating --> [*]: invalid (exit 2)
  Validating --> WaitingForPlace
  WaitingForPlace --> Preparing: place taken
  WaitingForPlace --> Returning: cancelled
  Preparing --> Starting
  Preparing --> Returning: content or folder failure
  Starting --> Sending
  Starting --> Removing: image missing or start failed
  Sending --> Waiting
  Sending --> Removing: arrival unknown or never ready
  Waiting --> CollectingEvidence: finished, main error, timeout or cancel
  Waiting --> Removing: container exited, out of memory or unreachable
  CollectingEvidence --> Removing
  Removing --> CollectingOutput: gone and main finished without error
  Removing --> Returning
  CollectingOutput --> Returning
  Returning --> [*]: result written (exit 0 or 1), or not writable (exit 3)
```

On a timeout, a cancel or a main session error, Waiting stops every session before CollectingEvidence, which then reads within the stop grace (FR-024, research R4).

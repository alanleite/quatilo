# Data model: the workspace's default and fallback model

## Models file (`packages/contracts`, `src/domain/workspace/models.ts`)

```ts
type ModelChoice = { model: string; thinking?: string };   // "provider/model", variant id
type ModelsFile = { version: 1; default: ModelChoice; fallback: ModelChoice };
type SessionModels = { model: string; thinking?: string; fallback: ModelChoice };
```

- `parseModels(parsed: unknown, providers: readonly string[]): ModelsFile | { problems: string[] }`: the strict schema, then every model's provider in `providers`; each problem starts with `models.yaml:` and names the field, such as `models.yaml: fallback.model: the provider nope is not declared in opencode.json`.
- `declaredProviders(parsed: unknown): string[] | { problems: string[] }`: the keys of `provider` in a parsed `opencode.json`, none when it has no `provider`.
- `sessionModels(file, step: { model?: string; thinking?: string }, providers): SessionModels | { problems: string[] }`: the rule of FR-004, and a step's model whose provider is not declared is a problem naming the step's model.
- `modelPattern` stays `provider/model`; the models file's provider is `[a-z0-9][a-z0-9-]*`; `thinkingPattern` is `^[a-z0-9][a-z0-9-]{0,31}$`.

## Step request (`session`)

| Field | Type | Since |
| ----- | ---- | ----- |
| `model` | `provider/model` | 004 |
| `thinking` | thinking, optional | 018 |
| `fallback` | `{ model, thinking? }`, optional | 018 |

## Result

| Field | Type |
| ----- | ---- |
| `ran` | `{ model, thinking: string \| null, fallback: FallbackReason \| null } \| null` |

`FallbackReason` = `credential-refused | usage-limit | rate-limit | provider-unavailable`. `ran` is `null` when no main session was created; otherwise it is the session's model and thinking at the end. The schema accepts a result without `ran` (results written before this spec, and requesters that read old facts); the Runner always writes it.

New diagnostic: `provider-failed` → outcome `failed`, retried by the queue.

## Runner domain

- `ProviderError = { type: string; status: number | null; message: string; retryAfterMs: number | null }`.
- `Snapshot` (complete) gains `mainProblem: null | { error: ProviderError; waiting: boolean }`: the error of the main session's last failed call, `waiting` when OpenCode still retries it (the latest assistant message has `retry` and no `error`), not waiting when the session failed (`mainError`). The adapter reads it on every complete snapshot from the main session's last 10 messages, newest first (the session's status says `running` also while it waits for a retry, so the messages are the only source), and `snapshot` takes `since`: the id of the resume message once the run switched; only messages after it count: the adapter walks the newest-first list until it meets the message whose id is `since`, OpenCode's own order, never a comparison of ids, and when `since` is absent from a full window, it reads the existing paginated message history and locates the resume there before taking the newest 10 after it; if the resume is absent, none count. An unreadable history makes the snapshot incomplete. The primary's failure and the end of the Runner's own interrupt, both before it, are never read as the fallback's.
- Between its interrupt and the resume message the Runner reads no snapshot; once switched, a main session whose last `idle` message precedes the resume message is not finished and not failed, and whether it failed comes only from its own `idle` message after the resume message, never from its session record, which may still hold the first model's failure (`src/domain/recent.ts`).
- `fallbackReason(error): FallbackReason | null` (pure, `src/domain/provider.ts`): the mapping of R2.
- `providerSignal(snapshot): { reason, error } | null`: a failed main session with a reason, or a waiting one whose type is `provider.rate-limit`, `provider.internal` or `provider.transport` with `retryAfterMs >= 30000`.
- `RunState` gains `onFallback: boolean` and `ran: Ran | null`, set when the main session is created (the primary) and when it switches (the fallback with its reason).
- `Observation.end` gains `providerFailed`, whose diagnostic is `provider-failed`, and `run.stopping`'s reason gains `provider-failed`.
- `opencodeConfig(models: string[], contextLimit)` sets the limit on the primary and the fallback.

## AgentSession port

| Function | Real adapter | Fake |
| -------- | ------------ | ---- |
| `create(c, { sessionId, model, thinking? })` | `POST /api/session` with `model: { providerID, id, variant? }` | records the model and thinking |
| `snapshot(c, mainId, since)` | as today, plus the main session's last 10 messages (`?limit=10&order=desc`), up to `since`; when a full window omits it, the existing paginated history establishes the boundary | scripted per poll, with `mainProblem`; records `since` |
| `interrupt(c, sessionId)` | `POST /api/session/{id}/interrupt?resume=false` | records it |
| `switchModel(c, sessionId, { model, thinking? })` | `POST /api/session/{id}/model` | records it, or `failed` when scripted |
| `resume(c, { sessionId, messageId, text })` | `POST /api/session/{id}/synthetic`, as `send` answers | as `send` |

`arrival` serves both the instructions and the resume message.

## Facts

`run.model-fallback`, owners `runner`, fact, version 1: `{ runId, attempt, from: { model, thinking }, to: { model, thinking }, reason, error: { type, status, message } }`, `thinking` and `status` nullable, `message` at most 300 characters, each run of 24 or more of `[A-Za-z0-9_-./+=]` replaced by `…` before it is cut.

## Studio

- `quatilo.versions` gains `ran jsonb` (nullable), written from the result of the attempt that recorded the version.
- The step's API answer gains `ran` on `current` and on each `history` entry: `{ model, thinking, fallback } | null`.
- `studio.yaml`: `version: 1`, `session: { contextLimit, timeoutSeconds }`.
- The flow step's `session` gains `thinking`.
- The Workspace port gains `models()` (`models.yaml`) and `opencode()` (`opencode.json`), each a parsed file or why it cannot be read.

## Dashboard

A run's model is `ran.model` from its `run.attempt-ended` result when present, else the request's; a run whose `ran.fallback` is set carries `fallback: <reason>`, drawn as a mark on its bar and in its details.

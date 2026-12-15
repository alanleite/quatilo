# Research: the workspace's default and fallback model

## R1. How OpenCode 2.4.5 reports a provider's failure

- **Decision**: read the provider's failure from the main session's messages. OpenCode classifies every provider error into a structured error, `{ type, message, status?, response?, retryAfterMs? }`, on the assistant message (`error`, when the call failed; `retry`, with `attempt`, `at` and the error, while it waits to retry) and on the session's last `idle` message (`outcome: failed` with the same error).
- **Evidence**: a probe on the pinned image (`ghcr.io/anomalyco/opencode@sha256:43f1…`) with a stand-in provider answering each status, plus OpenRouter and OpenCode Go with invalid keys, run on 2026-12-08 outside the repository:

| Provider answer | OpenCode error `type` | What OpenCode does |
| --------------- | --------------------- | ------------------ |
| 401, 403 (and OpenRouter's and OpenCode Go's real 401) | `provider.auth` | fails the session at once |
| 402; 429 whose message speaks of a usage limit; 429 with `retry-after` of hours | `provider.quota` | fails at once, `retryAfterMs` kept |
| 429 | `provider.rate-limit` | retries, honouring `retry-after` (a 1000 s header gave a retry due in 896 s); without one, about 11 retries over about 90 s, then fails |
| 500, 503 | `provider.internal` | retries as above, then fails |
| connection reset | `provider.transport` | retries as above, then fails |
| 400, 404 | `provider.invalid-request` | fails at once |
| 200 with a body that is not the protocol | `provider.invalid-output` | retries, then fails |
| a model or variant OpenCode does not know | `provider.no-route` on the `idle` message, no assistant message | fails at once |

- **Alternatives**: reading HTTP statuses ourselves (OpenCode already classifies them, including a 429 that is really a quota); asking the provider's usage endpoint (`/api/experimental/usage/limits`, OpenCode Go only, experimental).

## R2. Which errors count as the provider's

- **Decision**: `provider.auth` → `credential-refused`, `provider.quota` → `usage-limit`, `provider.rate-limit` → `rate-limit`, `provider.internal` and `provider.transport` → `provider-unavailable`. Not counted: `provider.invalid-request` (the request is wrong, and a 400 also covers a context that is too long, which another model would not fix by policy), `provider.invalid-output` (the answer is bad: the maintainer excluded it), `provider.no-route` (a model or thinking OpenCode does not offer is a mistake in the workspace, which falling back would hide), and every error that is not `provider.*`.
- **Rationale**: the four reasons are the maintainer's list: credential refused, usage limit, rate limit, unavailable.

## R3. When a retrying call counts

- **Decision**: a failed main session with one of the five types counts at once. A main session still running counts when its latest assistant message waits for a retry whose error is `provider.rate-limit`, `provider.internal` or `provider.transport` and whose `retryAfterMs` is 30 000 or more.
- **Rationale**: OpenCode's own retries recover from a blip in seconds, and give up within about 90 s when the provider sends no `retry-after`, which then counts as a failed session. Only a provider that asks to wait longer would hold the session, up to its timeout; `retryAfterMs` comes from the provider's header, so the rule needs no clock comparison between the machine and the container.
- **Alternatives**: switching on the first retry (a single 503 would move the rest of the session to the fallback); counting retry attempts (the backoff without a header ends in a failure anyway); comparing `retry.at` with the Runner's clock (two clocks).

## R4. Switch within the attempt, in the same session

- **Decision**: on a signal, the Runner, in the same container and session: interrupts the main session when it is still running (`POST /api/session/{id}/interrupt?resume=false`, which ends the waiting call as `aborted` and the session as `interrupted`), switches its model (`POST /api/session/{id}/model` with `{ providerID, id, variant }`, which records a `model-switched` message), and sends a synthetic message (`POST /api/session/{id}/synthetic`, which the model reads as user input and which starts the agent), with an id the Runner chose, so a second send returns the first.
- **Evidence**: the probe ran each path: a session failed with `provider.quota`, switched and resumed, finished `succeeded` on the new model; a session waiting 896 s for a rate-limit retry, interrupted, switched and resumed, finished `succeeded`; a session waiting a short retry, switched without interrupt, made its next call on the new model.
- **Rationale**: it keeps the conversation and the files the session wrote, costs no queue attempt, so "at most N attempts" stays true and a paid attempt is not spent on a failure the Runner can route around, and needs no new container.
- **Alternatives**: the next attempt uses the fallback (loses the work, spends an attempt, needs the queue to know which attempt fell back); a new session on the fallback in the same container (loses the conversation and meets the files the first one left).

## R5. Where the models live and who resolves them

- **Decision**: a root workspace file, `models.yaml`. Its schema, its validation and the rule that resolves a step's models live in `packages/contracts` (`src/domain/workspace/models.ts`), where every component imports them, as spec 015 puts the `services/` schema. The requester, Studio and the Orchestrator, reads the file and puts the primary and the fallback in the request; the Runner never reads it.
- **Rationale**: the Runner's request carries everything a session needs and the Runner knows nothing of defaults; the work item then records exactly which models were asked for, which Principle III's records need; one file read by every requester makes the fallback global for every Runner. Studio's own options keep only what is Studio's: the context limit and timeout of its rounds.
- **Alternatives**: `studio.yaml` (Studio's alone, the Orchestrator would read another component's options); the Runner reading `models.yaml` at run time (the request would no longer carry everything; a fallback changed in the folder would apply to work already queued with no record of it in the work item).

## R6. Validation at load

- **Decision**: strict schema, `version: 1`, `default` and `fallback` each `{ model, thinking? }`, unknown keys refused; a model is `provider/model` with a provider of lowercase letters, digits and dashes; a thinking is lowercase letters, digits and dashes; each provider must be a key of `provider` in the workspace's `opencode.json`, which every provider a session uses must have, since that is where its API key file is named. A step's own model is checked against the same list when its round starts.
- **Rationale**: "an unknown provider" has a precise, vendor-neutral meaning: one the workspace's OpenCode configuration does not set up. Whether a model or a thinking exists is OpenCode's catalog; a missing one fails the session at once with `provider.no-route`, which the session's evidence names.

## R7. Thinking

- **Decision**: a thinking is OpenCode's variant id, sent as `variant` in the model reference when the session is created and when it switches. OpenCode maps it per provider: for an OpenAI-compatible provider the probe saw `reasoning_effort: high` in the call for variant `high`; each model lists its variants, such as `none`, `low`, `medium`, `high`, `xhigh` and `max` for Claude Haiku 5.5 on OpenRouter and OpenCode Go, and `low`, `high`, `max` for GLM 5.3 Flash. Without a thinking, OpenCode uses the model's `default` variant. A step that names a model but no thinking gets none, since a variant belongs to a model.

## R8. When the fallback fails too

- **Decision**: a second signal, a request without a fallback, a fallback equal to the primary, or a switch OpenCode refuses ends the run `failed` with a new diagnostic, `provider-failed`, after stopping every session. The queue treats it as every failure but `request-invalid`: the item goes back up to its limit, and each new attempt starts on the primary.
- **Rationale**: without it, a session waits for a provider that asked for minutes or hours until its timeout; the distinct diagnostic tells people the provider, not the session, failed. Retrying on the primary is the maintainer's only return policy.

## R9. The paid proof

- **Decision**: the Runner's test workspace declares one more provider, `refused`, an OpenAI-compatible provider pointing at OpenRouter's API with a key that is not valid, written in the file (it is not a secret: OpenRouter refuses it). A `run-step` end-to-end test asks for `refused/openai/gpt-4.1-nano` with the fallback `openrouter/anthropic/claude-haiku-5.5`: OpenRouter refuses the first call with a real 401, free, and the session finishes on OpenRouter. It adds one or two paid requests to the ledger, under its ceiling.
- **Alternatives**: a stand-in provider in a second container (the session container must not reach the machine's network, and the refusal would not come from a real provider); a key file the test writes (the credentials folder is read-only and shared).

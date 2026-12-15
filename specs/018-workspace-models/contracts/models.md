# Contract: `models.yaml`, the request and the result

## `models.yaml`, at the workspace's root

```yaml
version: 1
default:
  model: openrouter/anthropic/claude-haiku-5.5
  thinking: low
fallback:
  model: opencode-go/claude-haiku-5-5
  thinking: low
```

- Strict: `version`, `default` and `fallback` are required; `thinking` and the top-level `image` are optional, any other key is a problem.
- `image`: a local image name or tag, selected for all workspace sessions. The Runner uses its configured default when absent.
- `model`: `provider/model`, the provider of lowercase letters, digits and dashes, and declared under `provider` in the workspace's `opencode.json`.
- `thinking`: OpenCode's variant of that model, lowercase letters, digits and dashes, at most 32 characters.

## A flow step's `session`

```yaml
session:
  model: openrouter/openai/gpt-5.5   # optional: only to change the default
  thinking: high                       # optional: only to change the thinking
  contextLimit: 200000                 # optional, from studio.yaml when absent
  timeoutSeconds: 1800                 # optional, from studio.yaml when absent
```

| The step names | The session runs on | Fallback |
| -------------- | ------------------- | -------- |
| nothing | the default model with the default thinking | the file's fallback with its thinking |
| `thinking` only | the default model with the step's thinking | the same |
| `model` only | the step's model with no thinking | the same |
| both | the step's model with the step's thinking | the same |

## `studio.yaml`

```yaml
version: 1
session:
  contextLimit: 200000
  timeoutSeconds: 900
```

## The step request's `session`

```json
{
  "instructions": "…",
  "skill": "write-spec",
  "model": "openrouter/anthropic/claude-haiku-5.5",
  "thinking": "low",
  "fallback": { "model": "opencode-go/claude-haiku-5-5", "thinking": "low" },
  "contextLimit": 200000,
  "timeoutSeconds": 900
}
```

`thinking`, `fallback` and `image` are optional; `fallback.thinking` is optional.

## The result's `ran`

```json
"ran": { "model": "opencode-go/claude-haiku-5-5", "thinking": "low", "fallback": "usage-limit" }
```

`null` when no main session was created; `fallback` is `null` when the session ended on its primary; `thinking` is `null` when the model ran with none.

## `run.model-fallback`

```json
{
  "runId": "…",
  "attempt": 1,
  "from": { "model": "openrouter/anthropic/claude-haiku-5.5", "thinking": "low" },
  "to": { "model": "opencode-go/claude-haiku-5-5", "thinking": "low" },
  "reason": "usage-limit",
  "error": { "type": "provider.quota", "status": 429, "message": "You have reached your 5-hour usage limit" }
}
```

## The step's API answer (Studio)

`current` and each `history` entry gain `ran`, the same object as the result's, or `null` for a version no round wrote.

## The resume message

The text the Runner sends, once, as a synthetic message after the switch:

> The AI provider refused or failed the previous model call, so this session now runs on another model. Continue the task from where it stopped.

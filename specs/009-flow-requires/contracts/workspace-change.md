# Contract change: the workspace as Studio reads it

Changes the `flows/*.yaml` section of [spec 007's workspace contract](../../007-studio/contracts/workspace.md), which is updated in place:

```yaml
version: 1
id: change
name: Change
requires: [idea]
steps: [...]
```

- `requires`, optional: the ids of the flows that must have a finished flow run on an artifact before this flow starts on it; a flow with requirements never starts on a new artifact. Each is a flow id, none repeated. Any finished run of a flow with that id meets it, whatever its version.
- A flow is refused when it requires an id that no valid flow of the workspace has, when it is on a requirement cycle (requiring itself included), or when it requires a flow that is refused.

# Contract: the workspace files the Orchestrator reads

The Pilot's formats. Every file is YAML, validated strictly: an unknown key refuses the file, and an invalid file is refused whole. The Orchestrator reads them each time it uses them.

## `listeners/<name>.yaml`

```yaml
version: 1
id: implement-after-change
on: flow-run.finished
flow: change
do:
  - execute: implement
```

`on` accepts only `flow-run.finished`; `do` holds exactly one `execute`. Two listeners may match the same fact; each starts its own execution unless the artifact has a run going.

## `executions/<name>.yaml`

```yaml
version: 1
id: implement
name: Implement the approved plan
restart:
  roles: [engineering]
steps:
  - id: implement
    session:
      skill: implement-plan
      contextLimit: 200000
      timeoutSeconds: 1800   # optional, 1800 by default
  - id: validate
    session:
      skill: validate-change
      contextLimit: 100000
      preview: [3000]
    onFail: { backTo: implement, max: 3 }
  - id: merge
    merge:
      waitMinutes: 60        # optional, 60 by default
    onFail: { backTo: implement }
```

A session step may override `model` and `thinking`; otherwise it uses `models.yaml`. Before each session dispatch the Orchestrator validates that file and `opencode.json`, resolves the step through the shared rule and sends its primary and fallback; invalid models or providers end the run as a setup failure without enqueueing the step.

A step has exactly one of `session` and `merge`; at most one step is `merge`, and it is the last. `restart.roles` is read by the later spec that lets people run an execution again; this delivery validates it.

An execution may declare `pullRequest: { titlePrefixes: { <tag>: <prefix> } }` (added by [spec 110](../../110-reopen-step/spec.md)): each key a tag, each prefix one line of 1 to 32 characters. Of the artifact's sorted tags, the first with a prefix goes before the pull request's title, with a space.

An execution may select `rollout: { flow, step }` using safe names for the approved flow step. It then requires a merge step and follows the checks, admission and approved schedule in the [rollout contract](../../064-rollout-approval/contracts/rollout.md); an execution without it retains its existing behavior.

## `services/<name>.yaml`

```yaml
version: 1
id: web
repository: https://github.com/example/web.git
branch: main
dependsOn: [api]
```

The [shared service format](../../015-runner-repositories/contracts/workspace-services.md) is validated by `validateServices` from `packages/contracts`. The code host names a repository's pull requests by the last two segments of its address or path, `<owner>/<repo>`, as the Runner does. An optional `merge.method` selects how the Orchestrator merges that service.

## `orchestrator.yaml` (optional)

```yaml
codeHost:
  apiUrl: https://api.github.com   # default
mergePollSeconds: 30               # default
```

## `.env`

Configure `QUATILO_GITHUB_APP_ID`, `QUATILO_GITHUB_INSTALLATION_ID` and `QUATILO_GITHUB_PRIVATE_KEY_FILE` for one App installation, or `QUATILO_GITHUB_TOKEN` for an explicit fine-grained token, never both. `quatilo up` passes the App identifiers and private-key path to the Runner, or copies the alternative token to its private file. The App key stays outside the workspace and the Quatilo repository. Credentials never reach a session, a fact, a work item or a log. Restart `quatilo up` after changing the settings. Lines are `NAME=value`; blank lines and lines starting with `#` are skipped; one pair of surrounding single or double quotes is removed from a value. The workspace's `.gitignore` names `.env`.

## `plugins/plugins.yaml`

The capability plugin foundation and its versioned contracts are described in [spec 045](../../045-orchestrator-plugins-base/contracts/capabilities.md); the additional simulated launch-evidence operations are in [spec 059](../../059-real-launch/contracts/capabilities.md). The registry is checked at Orchestrator startup; a workspace without the file configures no capability plugins. Those operations do not add launch admission or a controller to `orchestrator serve`.

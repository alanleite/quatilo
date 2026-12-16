# Contract: the workspace as Studio reads it

Every file is YAML, validated strictly: an unknown key is a problem. Studio reads them each time it uses them and never writes them.

```text
<workspace>/
  catalog.yaml
  flows/<any>.yaml      one flow per file
  teams/<any>.yaml      one or more teams
  studio.yaml           Studio's options
  <round text>          optional: what every round is told, named in studio.yaml
  models.yaml           the default and fallback model, spec 018
  opencode.json         the Runner's OpenCode configuration
  .opencode/            skills, agents and a .gitignore
```

## `catalog.yaml`

```yaml
components:
  textarea:
    description: Several lines of free text, such as a problem or a requirement.
    value: value
    props:
      label: { type: string, required: true }
      placeholder: { type: string }
      maxLength: { type: integer }
      value: { type: string }
```

- A component name is a safe name.
- `value` names one of the component's props: the prop that holds the field's value. A field declares its other props; its value is separate.
- A prop type is one of `{ type: string | integer | number | boolean, required?: boolean }`, `{ type: choice, values: [string, ...], required?: boolean }` or `{ type: list, items: <a prop type without required>, required?: boolean }`.
- The value prop alone may use `{ schema: <JSON Schema> }` instead. See the [supported schema forms and limits](../../062-extensible-review/contracts/studio.md#catalog-values). Studio records the validation descriptor with the version, so later catalog edits cannot change what that version accepts.

## `flows/*.yaml`

As docs/product/workspace.md shows:

```yaml
version: 1
id: idea
name: Idea
steps:
  - id: describe
    name: Describe the idea
    fields:
      - name: idea
        component: textarea
        props: { label: What is the idea? }
        required: true
    rule:
      minPeople: 1
```

- `id` and every step `id` are safe names of at most 48 characters; step ids are unique in the flow. `version` is a positive integer.
- Optional `title: { step, field }` names a declared read-only field whose catalog value prop declares a string type, directly or in its schema; the run's flow copy keeps this reference.
- A step: `id`, `name`, `fields` (at least one), optional `skills` with optional `start` and `revision`, each a safe name; a start skill requires a revision skill. Optional `session` holds optional `model` (`provider/model`), `thinking` (added by [spec 018](../../018-workspace-models/contracts/models.md)), `contextLimit` and `timeoutSeconds` (positive integers). Optional `rule` holds `minPeople` (at least 1) and optional `roles` (safe names, unique); omitted, it defaults to one person and no roles.
- A step may declare `code: { read: true }` for all services or add a nonempty `services` list of unique safe service ids for a subset; absence gives its rounds no service code. See [spec 032](../../032-studio-code-read/contracts/access.md).
- A step with a start skill may declare `rollout: true` to require the approved `spec.md` and `rollout.json` pair. The [rollout contract](../../064-rollout-approval/contracts/rollout.md) defines the supported schedules, approval validation and incomplete question rounds. Absence preserves existing flows.
- A field: `name` (a safe name, unique in the step), `component` (in the catalog), optional `props` (only the component's props, without its value prop, each of its type, every required prop present), optional `readOnly` and `required` (false by default). A step with a revision skill but no start skill may not have a field both `readOnly` and `required`; a step without skills accepts it but has no round to fill it.
- `reopen`, optional (added by [spec 110](../../110-reopen-step/spec.md)): `{ roles: [..] }`, the roles that may reopen a finished step of a run of the flow, each a safe name, none repeated. Without it nobody may reopen. Studio reads it from the flow file as it is now, not from a run's copy.
- `tags`, optional (added by [spec 109](../../109-artifact-tags/contracts/workspace.md)): a nonempty list of tags the flow applies to the artifact when a run of it starts. A step may declare `tags: { apply, remove }`, each optional and a nonempty list when present, at least one of them given, applied then removed when the step finishes. A tag is lowercase letters, digits, `-` and `:`, starts with a letter or a digit and has at most 32 characters; a tag repeated in one list, or both applied and removed by one step, refuses the flow.
- Two flows with the same `id` are both refused.
- `requires`, optional (added by [spec 009](../../009-flow-requires/contracts/workspace-change.md)): the ids of the flows that must have a finished flow run on an artifact before this flow starts there; none repeated. A flow is refused when it requires an id no valid flow has, when it is on a requirement cycle, itself included, or when it requires a refused flow.

## `teams/*.yaml`

```yaml
version: 1
members:
  - email: ana@example.com
    name: Ana Lima
    username: ana
    roles: [product]
```

A username appears once across every file; roles are safe names. A person's roles are those of their entry.

## `studio.yaml`

```yaml
version: 1
session:
  contextLimit: 200000
  timeoutSeconds: 900
instructions: round.md
```

The defaults a step's rounds use when the step declares no `session` or leaves a value out. Every value of `session` is required here. The model moved to `models.yaml` with [spec 018](../../018-workspace-models/contracts/models.md). `instructions`, optional and added by [spec 012](../../012-round-speed/spec.md), names the round text: a file of the workspace by a relative path with no `.` or `..` segment, sent before every round's request, as [round.md](./round.md) says. Studio reads it each time a round starts; one it cannot read, or that a link takes outside the workspace, fails the round at once.

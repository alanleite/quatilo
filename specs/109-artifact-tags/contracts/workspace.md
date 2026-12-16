# Workspace change: tags in flows

Adds to [spec 007's workspace contract](../../007-studio/contracts/workspace.md), `flows/*.yaml`.

```yaml
version: 1
id: plan
name: Long-term plan
tags: [long-term-plan, draft]
steps:
  - id: approve
    name: Approve the plan
    tags:
      apply: [approved]
      remove: [draft]
    fields:
      - name: plan
        component: textarea
        props: { label: The plan }
        required: true
```

- A tag matches `^[a-z0-9][a-z0-9:-]{0,31}$`: lowercase letters, digits, `-` and `:`, starting with a letter or a digit, at most 32 characters. Nothing registers tags.
- A flow's `tags`, optional, is a nonempty list of unique tags applied when a run of the flow starts.
- A step's `tags`, optional, holds `apply` and `remove`, each optional and a nonempty list of unique tags when present, at least one given, with no tag in both. When the step finishes, Studio applies, then removes.
- Any problem refuses the whole flow. The run's copy of its flow keeps the tags it started with.

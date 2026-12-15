# Project pstack model routing

This is a pstack convention, not an OpenCode setting or permission grant. Before
each authorized subagent dispatch, select the role that describes its actual
job, and run from the project root:

```sh
bun .opencode/pstack/resolve-model.ts ROLE
```

For a configured role, pass the returned exact `value` to the dispatch tool's
model parameter when that parameter exists and its actual schema accepts the
identifier. Any role can return a list: assign entries to separate workers or
reviewers in order, and never pass the array as one model parameter. If there
are more workers than entries, cycle in order unless the current request says
otherwise. A scalar applies to each worker in that role. Honor higher-priority
instructions, explicit current-request choices, permissions, budget and tool
limits first. A configuration file never authorizes delegation or paid calls.
If the permitted tool cannot select a model, report the limitation. A configured
`fallback` may be used only after an explicit, confirmed model unavailability
or quota/rate limit for that dispatch, and only when the fallback dispatch is
itself permitted and authorized. Report the failure and substitution. Never
fallback to bypass a tool refusal, permission denial, policy restriction,
unknown error, invalid configuration, or a limit on the whole tool or budget.
Do not silently substitute a different model.
Do not claim independent or cross-provider review without evidence.

If the file or role is absent, omit the model parameter and use the session's
normal dispatch default, if delegation is otherwise allowed. Invalid JSON,
schema, unreadable file, or an unknown role is an error: do not dispatch using
that configuration or silently treat it as absent. Report the error and ask for
correction. Configured models must still be currently available and authorized.

The project-local, versionable file is `.opencode/pstack/models.json`. It has
required `version` (the number `1`) and `roles` (an object), and optional
`crossJudgeByProvider` (an object) and `fallback` (one model ID). Roles are
optional; their values are exact `provider/model` strings with an optional
`#variant`, or nonempty arrays of distinct such strings. The model part may have
several segments, as in `openrouter/vendor/model`; the provider is the first.
The accepted role names are `feature`, `refactoring`, `bug-fix`, `performance`,
`hillclimb`, `judgment`, `prose`, `arena-candidates`, `arena-cross-judge`,
`swarm-worker`, `interrogate-reviewer`, `code-reviewer`, and `exploration`.
`code-reviewer` must list at least two models; the project `quatilo-review`
skill dispatches one reviewer per entry at the same time, each with the same
closed list of files it may read. Unknown keys, empty
values and malformed identifiers are rejected. The resolver validates the
entire file, not just the requested role.

For a cross-judge, resolve with the candidate's exact provider ID:
`bun .opencode/pstack/resolve-model.ts arena-cross-judge . PROVIDER`.
An entry in `crossJudgeByProvider` for that provider overrides the
`arena-cross-judge` role for that candidate only; absent an entry, the role
applies. If neither is configured, omit the model parameter. Judge each
candidate with its corresponding resolved judge; verify actual provider
independence before claiming it. Do not infer a provider from a display name.
Each provider-map value must be one model ID, and its key a provider ID.

`setup-pstack` describes how to create or change this file after exact approval.
Upstream pstack includes no configured file. Quatilo's choices live in the
versioned `.opencode/pstack/models.json`, reviewed and committed by the project;
it must not contain credentials.

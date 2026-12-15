# Merge policy contract

`services/<id>.yaml` accepts optional `merge: { method: merge | squash | rebase }`. Values are lower-case. Unknown keys and values fail normal service validation. Omitting `merge` keeps the existing GitHub-default request.

The GitHub adapter checks the repository and the active rules for the intended target branch for explicit methods. Every applicable pull request rule with an allowed-method list must include the selected method. Required linear history excludes `merge`, and a required merge queue prevents a direct merge. An incomplete page, malformed policy, unavailable read, or retargeted pull refuses the call before the write. These are definite refusals subject to the existing bounded retry or stop path, not unknown outcomes. The adapter confirms the current head and base before sending `sha` and `merge_method`; GitHub still enforces its rules at the write. Disallowed methods and GitHub refusals do not fall back to any other method.

# Research

- GitHub's merge endpoint accepts `sha` and `merge_method`. This adapter currently sends `sha` alone. Only an explicit choice adds policy reads and the `merge_method` parameter.
- [Get a repository](https://docs.github.com/en/rest/repos/repos#get-a-repository) exposes `allow_merge_commit`, `allow_squash_merge` and `allow_rebase_merge`. [Get rules for a branch](https://docs.github.com/en/rest/repos/rules#get-rules-for-a-branch) returns active rules across organization and repository rulesets. A `pull_request` rule can restrict methods; required linear history excludes a merge commit. Intersect the hosted methods and applicable restrictions, handling incomplete policy conservatively. GitHub remains final authority, including branch protections not exposed by the rules endpoint.
- Compare the chosen method only; silent fallback or a change to automatic selection would break the company's explicit policy.
- The review stand-in proves behavior for the returned decision, not what any particular live ruleset returns. A blocked aggregate or refused merge still prevents an automatic merge when no review decision is reported.

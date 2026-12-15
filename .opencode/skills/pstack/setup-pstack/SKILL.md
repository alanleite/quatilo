---
name: setup-pstack
description: "Inspect and propose pstack role-to-model choices for OpenCode. Use when asked to configure pstack models or budgets; do not persist a choice without explicit approval."
disable-model-invocation: true
---

# Setup pstack

Adapted from pstack by Lauren Tan (@poteto), `cursor/plugins`, revision
`eb55343ae3a4756eb49fee9367d1e870992414b4` (0.15.50). Preserve the
[upstream license](../LICENSE) when copying. This is the local OpenCode
adaptation; it replaces the upstream model rule and hard-coded model slugs.

## OpenCode adaptation

1. Discover the model-listing and dispatch tools actually available in this
   session and inspect their schemas. A listed model is not proof that a
   specific subagent tool accepts it or that the user has authorized paid use.
   Do not run a model to probe availability. If capabilities are unknown, say so.
2. Ask about budget and intended roles. Propose a mapping for feature and
   refactoring, bug fix, performance, hillclimb, judgment and prose, arena
   candidates and cross-judge, swarm workers, and interrogate reviewers.
   Prefer the session default when no confirmed model selection is needed.
   Use exact detected `provider/model` identifiers and only confirmed variants;
   do not infer reasoning levels, rewrite model names, or silently fall back
   to a different provider. Independent panels require independently permitted
   dispatch and actual distinct providers; otherwise label them unavailable.
3. Read `.opencode/pstack/model-routing.md` and any existing
   `.opencode/pstack/models.json`. Show the exact proposed full JSON, its exact
   project-local destination, costs and unknowns. This is a pstack convention,
   not a native OpenCode model rule. Preserve existing roles not being changed.
   A proposal, invocation, general approval to configure, or silence does not
   authorize writing: request and obtain explicit approval of the exact complete
   mapping and destination. If the file changed since the proposal, re-read it
   and obtain approval for the revised exact contents before writing.
4. Only after that approval, write the approved JSON to
   `.opencode/pstack/models.json`. Validate the entire resulting file with
   `bun .opencode/pstack/resolve-model.ts feature`; a missing `feature` role
   is valid. On validation failure report the error and do not use the file.
   Do not write globals, credentials, or any other configuration. Do not commit.
5. A current task's instruction not to record model choices prevails over
   these general instructions. Never assume a provider-specific dispatch schema,
   model rule, slash command, agent type or model slug exists in OpenCode.

Offer the existing verification skills only if useful; loading one or creating
instructions does not authorize application runs or external actions.

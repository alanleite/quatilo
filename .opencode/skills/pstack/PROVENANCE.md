# pstack for Quatilo

Source: https://github.com/cursor/plugins/tree/eb55343ae3a4756eb49fee9367d1e870992414b4/pstack
Version 0.15.50, revision `eb55343ae3a4756eb49fee9367d1e870992414b4`.
The 57 skill directories are copied from that revision, except the two
verification skills. Their OpenCode adaptations (`create-verification-skill`
and `maintain-verification-skill`) live beside this package in
`.opencode/skills/`, each with its own LICENSE and PROVENANCE.md, and are the
official copies for this repository.
See LICENSE for the upstream MIT license.

The earlier OpenCode validation covered only the two adapted verification skills, not
the other skills in this directory. Local OpenCode changes are explicitly
marked in each skill. The upstream text remains as reference where useful, but
the adaptation takes precedence over Cursor-only instructions. `setup-pstack`
is rewritten for discovery and exact explicit approval, not automatic configuration.
The adaptation does not establish runtime compatibility or grant permissions.
Use available tools and existing project instructions and approvals; report
unavailable capabilities instead of bypassing them.

Local rewrites replace vendor-specific automation in `automate-me` and
`make-bot-ui` with scoped, capability-checked workflows rather than removing
those skills. The `poteto-help` index now links only packaged files; verification
skills outside the package are discovered by ID. Unsafe unattended shipping and
cleanup playbooks were replaced with bounded, approval-aware instructions.
Playbook notices were reworded without weakening the reference checker.

Spec Kit owns the project's constitution, specifications, plans and tasks.
Use pstack to reason about designs or guide verification, not to override the
constitution, established architecture decisions, or Spec Kit artifacts.
Machine-wide copies of the verification skills may exist in
`~/.config/opencode/skills/`; in this repository the project copies take
precedence, and `skills:check` reports the global copies as shadowed.

The project-local `.opencode/pstack/model-routing.md` and Bun resolver add a
versioned-file convention for per-role dispatch choices. Upstream pstack ships
no model configuration, and `setup-pstack` writes `.opencode/pstack/models.json`
only after exact approval. Quatilo approved and versions its own choices in that
file; they are project configuration, not part of the upstream package.
Orchestration instructions resolve and pass configured choices only through
available, permitted dispatch tools. This convention is not an OpenCode native
configuration feature and does not change authorization or approval gates.
The `code-reviewer` role is a project addition used by the `quatilo-review`
skill outside this package; it lists the two reviewers that run in parallel,
`openai/gpt-6.1-sol` and `claude-agent/sonnet`, each given a closed list of
the files it may read. `interrogate-reviewer` lists two adversaries:
`claude-agent/sonnet` and `openai/gpt-6.1-sol`.
Model IDs may have several segments after the provider, as OpenRouter uses.
It supports per-candidate-provider cross-judges and a configured fallback only
for explicit model unavailability or rate/quota limits, never for denied
permissions, unknown errors, or a limit on the whole tool or budget.

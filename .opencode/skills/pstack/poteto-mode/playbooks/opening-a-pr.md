> **OpenCode adaptation (local):** This pstack playbook is subject to the
> authority, delegation, tool, model, evidence and side-effect constraints in
> `../SKILL.md` and the active session instructions. Platform-specific commands and
> agent parameters are not assumed. Do not automatically commit, push, deploy,
> delete, contact others or bypass gates. Where independent dispatch is not
> authorized or available, work directly where feasible and report the gap.

### Opening a PR

Invoked at the end of every other playbook.

Work from a git worktree off trunk, and keep unrelated work out of it. Rebase into small, landable commits. Review the diff with the project checks. Commit, push and open a PR only when authorized.

Title: `type(scope): subject`, naming a real symbol when one carries the change. Body: a one-minute briefing under 40 lines with these `##` headings in order, dropping empty ones: `## Why`, `## What changed`, `## Scope`, `## Tradeoffs` (only rejected alternatives a reviewer would otherwise ask about), `## Blast Radius`, `## Verification`.

Stack follow-ups by base branch. Open PRs ready, through the run's PR tool with `draft: false`. Without one, use `gh pr create` without `--draft`, or `origin pr create --status open` when Origin's CLI resolves the repository. Opening a PR does not start a babysit.

> **OpenCode adaptation (local):** This pstack playbook is subject to the
> authority, delegation, tool, model, evidence and side-effect constraints in
> `../SKILL.md` and the active session instructions. Platform-specific commands and
> agent parameters are not assumed. Do not automatically commit, push, deploy,
> delete, contact others or bypass gates. Where independent dispatch is not
> authorized or available, work directly where feasible and report the gap.


### Worktree and simulator cleanup

Inspect disk usage and `git worktree list` without changing state. Identify
ownership, active sessions, branch state, tracked and untracked changes, and
whether each candidate is still needed. A clean worktree is not automatically
unused. Do not delete, force-remove, prune, erase caches or touch simulators
without the user's explicit approval of the precise targets. Never discard other
people's work. Report candidates and risks; for approved removals use the
supported non-forced operation and stop on unexpected files or activity.

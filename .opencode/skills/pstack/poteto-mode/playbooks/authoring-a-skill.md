> **OpenCode adaptation (local):** This pstack playbook is subject to the
> authority, delegation, tool, model, evidence and side-effect constraints in
> `../SKILL.md` and the active session instructions. Platform-specific commands and
> agent parameters are not assumed. Do not automatically commit, push, deploy,
> delete, contact others or bypass gates. Where independent dispatch is not
> authorized or available, work directly where feasible and report the gap.

### Authoring or modifying a skill

**You own the skill's voice.**

1. Use available skill-authoring instructions for authoring SKILL.md files.
2. Validate the skill: frontmatter has `name` and `description`, referenced files exist, cross-skill links resolve.
3. Test cases if structural. Skip if subjective.
4. Run **Opening a PR**.

When in doubt, delete. Keep only prose that changes a decision. Tell it to do the thing and skip the reason. Explain only when the rule is confusing without one. Match tone to scope. Point at structural sources (types, READMEs, config) per the **encode-lessons-in-structure** principle skill. Delegate to other skills by path. Don't restate. A workflow you keep hitting but isn't captured → propose a new skill.

**Reply:** summary of the skill, key design decisions, validation notes.

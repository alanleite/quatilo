# Provenance

- Upstream: https://github.com/cursor/plugins/tree/eb55343ae3a4756eb49fee9367d1e870992414b4/pstack
- pstack 0.15.50 by Lauren Tan (@poteto), MIT license in `LICENSE`.
- This is Quatilo's maintained OpenCode adaptation of the upstream skill.
- In this repository OpenCode loads this copy, because project
  `.opencode/skills` sources take precedence over a global skill with the same
  ID.
- The feature map and the application verification skill belong to the target
  project; this skill neither creates nor runs them on install.
- Load explicitly by ID. Loading the skill does not authorize any effect.

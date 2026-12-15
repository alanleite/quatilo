# Provenance

- Upstream: https://github.com/cursor/plugins/tree/eb55343ae3a4756eb49fee9367d1e870992414b4/pstack
- pstack 0.15.50 by Lauren Tan (@poteto), MIT license in `LICENSE`.
- This is Quatilo's maintained OpenCode adaptation of the upstream skill.
- The global install stays for other projects. In this repository OpenCode loads
  this copy, because project `.opencode/skills` sources take precedence over
  `~/.config/opencode/skills`, and `bun run skills:check` reports the global
  copy as shadowed rather than as a duplicate ID.
- Load explicitly by ID. Loading the skill does not authorize any effect.

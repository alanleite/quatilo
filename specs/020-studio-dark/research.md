# Research

- Decision: reuse the existing `data-theme="dark"` palette. `App.tsx` renders `UiRoot` with `data-theme="light"`; `tokens.css` already defines dark values and `base.css` includes dark disabled-state rules.
- Alternative: a new theme mechanism or selector. Rejected as unrequested.
- Follow-up during implementation: verify hard-coded `cycle.css` border and actual contrast rather than assuming all existing dark tokens pass.

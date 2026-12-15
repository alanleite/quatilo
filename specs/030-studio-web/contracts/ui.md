# UI contract

- Home shows actionable steps, active recorded review waits and ongoing work, with links to the associated step or artifact. Empty, loading and failed reads differ.
- The change view exposes every available flow step, version and supported field. Input and reaction requests carry the displayed version, and only API-allowed actions are offered; refusals are visible.
- Execution shows run and per-step progress, observed returns, PR links and recorded merge status. Unavailable reasons, checks and reviewer details are not invented. Untrusted links are restricted to HTTP(S).
- All flows remain usable even when the optional navigation file does not match the workspace. No company-specific flow, step or field ID appears in application logic.
- Both themes and narrow layouts preserve readable content, keyboard-operable actions and existing sign-in and sign-out.

# Verification

Run focused domain and rendering tests through `bun run test <path>`, then `bun run check` with disposable databases and the Runner test credentials. Capture before and after with an isolated disposable browser, at 1440 and 390 pixels, using representative recorded-format synthetic events: multiple runs, retry, failure category, PR update and merge, unsafe link and missing context. Review both sizes; separately test the empty history. Do not use staging.

Reviewed synthetic panel captures, kept outside the repository: `before-desktop.png`, `before-mobile.png`, `after-v2-desktop.png` and `after-v2-mobile.png`. They render the real component and CSS with synthetic events, not an end-to-end running application. The v2 captures have the same hashes as the reviewed first after captures.

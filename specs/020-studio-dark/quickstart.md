# Verification

1. Run the focused Studio web rendering and contrast tests with `bun run test <path>`.
2. Inventory affected screens and capture each at 1440 and 390 pixels in the disposable browser through the Studio `/standalone` page and its relay; review every screenshot. Run `layout-check.js` on Home, step, journey, and board at both widths; it compares light and dark geometry. `contrast-check.js` checks rendered text, focus, opacity and text-input borders; it does not measure the native radio boundary or every button boundary.
3. Run `bun run check`, following `docs/contributing/how-we-work.md` for its prerequisites.

# Research: Extensible Fields and Visual Review

## Value validation

**Decision**: Expose a small JSON Schema 2020-12 subset, validated strictly by Zod before using the installed `z.fromJSONSchema` converter. Permit plain scalar, object and array shapes with common bounds, enumerations and literals where the converter preserves the meaning. Reject unsupported forms instead of ignoring keywords.

**Rationale**: The catalog accepts configuration, not executable validators. A self-contained, reference-free, bounded descriptor can be copied unchanged into a field's stored validation rule.

**Alternatives considered**: A temporary `bun -e` probe validated `{point: [0, 1, 2]}` and rejected a missing point, a short tuple, an extra key and an external reference with Zod; a temporary SchemaSafe package probe also passed those shapes, but would add a separate validation runtime. Generic TypeScript code per component would require server changes.

## Static HTML

**Decision**: Parse untrusted HTML as data with `parse5`, retain only static elements and attributes in the preview document, block cross-origin loading with CSP, render in an empty-sandbox iframe, and keep the clickable pin layer outside it.

Parse with scripting disabled, matching the iframe. Supply the sanitized markup as `srcdoc`, with a trusted CSP meta before any preview content. Keep plain structure, headings, text, lists, tables, inert controls and raster images. Allow presentation attributes only, including class, ID and inline style, plus `src` only for inline raster images. Omit author metadata, script elements and handlers, navigation and resource attributes, nested frames, embedded content and foreign namespaces. Standalone style blocks and inline CSS are allowed under `default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`, so CSS cannot download styles, fonts or images. The frame has no scripts and no inner scrolling.

**Rationale**: A sandbox alone does not stop frame resource requests or a frame replacing its own content. The existing Markdown path never inserts raw HTML in the app DOM. An earlier internal prototype uses an iframe helper for selecting elements; the Pilot's no-JavaScript decision instead uses coordinates. A relative resource is unavailable in the Pilot preview: authors can inline styles and raster images.

**Alternatives considered**: A direct iframe URL would require a separate credential path. A DOM-reading helper would need a script and a message protocol. The app-owned layer needs neither and works with a fixed in-frame viewport.

# Analysis: Artifact file library

## Artifact review round 1

Scope: the files in `specs/056-artifact-library/` before this report. Deployment and exclusions are in `spec.md`. Reviews started 2026-12-14 21:40 UTC.

| Reviewer | Model | Session | Result |
| --- | --- | --- | --- |
| Sol | `openai/gpt-6.1-sol` | `ses_d898069adffeM8QdvYCThFh90C` | 3 medium findings |
| Sonnet | `claude-agent/sonnet` | `ses_d898069aaffeYXuyqEEvx4VuFC` | 4 high, 8 medium, 4 low findings |

### Accepted mechanical corrections

- Bound upload reads and cover oversize, missing-length, chunked and interrupted bodies in Studio and the proxy (Sonnet H2).
- Assign tests for reaction metadata, legacy open reactions, selection-versus-reaction races and mismatch/tamper checks in the Orchestrator (Sonnet H1/H4/M1/M6; Sol finding 3).
- Assign upload warning and deferred-round warning to both artifact presentations, refresh notifications and changed-site visual review (Sol finding 2; Sonnet M5/M8).
- Name Studio and content-store agent guidance and the deferred-round status update (Sonnet M7/L1).

### Needs design decision

- The contract needs precise operation identity, replay and rejection behavior. Content identity is not an operation identity, because an intentional reattachment must be recorded but a retry must not duplicate history (Sonnet H3; Sol finding 1).
- The allowed content formats are decided, but actual-byte validation for text, Markdown and JSON, along with safe download naming and response headers, needs a concrete design that satisfies that decision without relying on the declared type (Sonnet M2/M3; Sol finding 1).

### Other dispositions

- A changed file at the same path does not replace the original file's considered state; the approved architecture states this. Filename and type classification details are part of the pending contract design, not new capabilities.
- Unbounded library history pagination, malware scanning, rate limiting and encryption at rest are outside the spec; do not add them in this review (Sonnet M4 and out-of-scope suggestions). List these as needs-decision follow-ups.
- The reference path uses the existing Runner safe-path contract; add explicit collision and traversal cases (Sonnet M6). Selection verification must not change role-counting rules (Sonnet L4).
- Existing agent guidance remains true for current code and is updated with the implementation, not preemptively (Sonnet M7). `bun run check` includes `docs:check` (Sonnet M8).
- Sonnet L2/L3 identify no defect; reaction idempotence and hash identity are already in the artifacts. Sol's data-model coverage lists tasks by meaning; exact constrained-field citations still require the normal analysis pass.

**Verdict**: The lead approved the two technical decisions on 2026-12-14. Their contract and model details are incorporated; run the extra review round. No implementation started.

## Artifact review round 2

Sol (`ses_d897cf352ffeaxeolpQNibL1ff`) reported two medium findings; Sonnet (`ses_d897cf350ffeUKqbh0E7UzRs3t`) reported one high, five medium and three low findings. Both read the complete permitted list.

The high finding and Sol's first medium identify the same ambiguity: incomplete requests cannot be fingerprinted, and operation receipts differ from user-visible history. The artifacts distinguish complete deterministic outcomes from interrupted and transient requests and separate the receipt ledger from history. The other accepted mechanical corrections define the binary framing, safe names, archive and retry tests, and the path to existing contracts. The remaining field-citation duplication Sonnet proposed is rejected: the project requires one citation per constrained field, already present in T004, T009 and T015. Existing docs must be updated only if the implementation leaves them outdated; the plan already requires this.

Sonnet's proposals for ledger retention, operation-ID bounds and JSON nesting limits are outside the requested scope; record them as needs-decision follow-ups. No third artifact-review round is started.

## Code review round 1

Scope: working tree against `7417fca3a42d8b9f54893ac699e72b7819cd0825`, including untracked files. Dispatched 2026-12-14 23:46:56 UTC.

| Reviewer | Model | Session | Started UTC | Finished UTC |
| --- | --- | --- | --- | --- |
| Sol | `openai/gpt-6.1-sol` | `ses_d890bcd66ffe9nvhrYrWKaIykq` | 23:47:26 | 23:48:44 |
| Sonnet | `claude-agent/sonnet` | `ses_d890bcd62ffeQtfBVkXwutltVk` | 23:47:26 | 23:49:27 |

- **Medium, fixed** (Sol): the StudioApi fake differed from the HTTP adapter on validation, byte quota, operation conflicts and refusal replay. The fake and shared contract now cover those outcomes.
- **Low, fixed** (Sonnet): history entries can share a timestamp and identity; the React key also uses their ordered position.
- **Low, fixed** (Sonnet): concurrent retained-byte quota was not tested separately from the concurrent count limit. An HTTP/PostgreSQL test now races two attachments against the 100 MB limit.
- **Rejected** (Sol and Sonnet): allowing `fields.json` contradicts the approved artifact architecture, which reserves it for the step form; HTML and SVG remain version files.
- **Rejected** (Sonnet): retaining state-dependent refusals is explicitly specified by `data-model.md` and the operation contract; replaying the same operation preserves its original outcome.
- **Needs decision** (Sonnet): ordering files chronologically and changing collision policy are out of scope; see T042 and T044. The lead subsequently approved T043, authenticating and checking access before buffering uploads. No blocker or high finding was accepted.

**Verdict**: Pass after the in-scope medium and low fixes; no second round is required.

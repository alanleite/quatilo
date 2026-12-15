# Code review

## Review round 1: code review of spec 095

Scope: branch changes from `f88886ad6685c93761404be14ba9ac02a55d7fd3`. Deployment
context and exclusions are in [the spec](spec.md). Times are UTC, 2026-12-15.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d869b9a15ffe9GiZXnnF7M0Z8U` | 11:08:56 | 11:09:14 | 11:09:48 | 1 high, 1 medium |
| Claude | `claude-agent/sonnet` | `ses_d869b729bffeg6VXzu6lEXmBl4` | 11:08:56 | 11:09:25 | 11:12:30 | 1 medium, 4 low, 3 out of scope |

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| C1 | In scope | High | A file answer's content type was not compared with the document; `*/*` accepted anything | `apps/studio/test/openapi.ts`, `apps/studio/openapi.yaml` | GPT | Fix: the harness passes the answer's content type, the document lists each concrete media type Studio answers, and the checker compares them; negative tests added. |
| C2 | In scope | Medium | An answer to an unmatched path was accepted by its code alone, whatever its status or envelope | `apps/studio/test/openapi.ts` | GPT | Fix: 400, 401 and 404 only, each checked against its error schema; negative tests added. |
| C3 | In scope | Medium | The guide stated the state of the code (no reverse-proxy test, the web app's plain HTTP) | `docs/architecture/build-your-own-app.md` | Claude | Fix: removed; the reverse-proxy gap is in Build status, which already held the plain-HTTP one. |
| C4 | In scope | Low | The checker silently ignored keywords it does not enforce | `apps/studio/test/openapi.ts` | Claude | Fix: an unsupported keyword throws; test added. |
| C5 | In scope | Low | Query parameters are not checked against the document | `apps/studio/test/openapi.ts` | Claude | Fix: stated as a gap in Build status. |
| C6 | In scope | Low | T005 unchecked and the spec still a draft | `tasks.md`, `spec.md` | Claude | Fix: done after the checks; spec marked implemented. |
| C7 | In scope | Low | The download exists only in a built site, not under `vitepress dev` | `docs/.vitepress/config.mjs` | Claude | Rejected: the site is published from the build, which SC-004 requires and the check verifies; dev serving is not a requirement. |
| C8 | Out of scope | | `/v1`, CORS and generation from code | `apps/studio/src/domain/api.ts`, `openapi.yaml` | Claude | Already follow-ups T006, T007 and T008. |

Verdict: fix and run round 2 (C1 was high); see round 2.

## Review round 2: code review of spec 095

Same scope, after the round 1 fixes (commit `2d19e265`). New reviewer sessions.

| Reviewer | Model | Session | Dispatched | Started | Finished | Findings |
| --- | --- | --- | --- | --- | --- | --- |
| GPT | `openai/gpt-6.1-sol` | `ses_d8698e1bfffeJarRosuzOHn8uk` | 11:11:55 | 11:12:13 | 11:13:07 | 1 medium, 1 low |
| Claude | `claude-agent/sonnet` | `ses_d8698b94dffe8WoUNrWpeWGges` | 11:11:55 | 11:12:23 | 11:13:40 | 1 medium, 2 low, 2 out of scope |

Times in both rounds are as each reviewer reported them.

| ID | Scope | Severity | Finding | Location | Found by | Decision |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | In scope | Medium | JSON downloads were documented as a JSON string, which refuses an object such as `fields.json` | `apps/studio/openapi.yaml` | GPT | Fix: `application/json` downloads take the open `Json` schema. |
| D2 | In scope | Low | The `after` cursor's 16-digit and safe-integer bounds were not documented | `apps/studio/openapi.yaml` | GPT | Fix: documented with `maxLength: 16` and the bound; a test ties them to the router. |
| D3 | In scope | Medium | Round 2 was not recorded | `review.md` | Claude | Fix: this section. |
| D4 | In scope | Low | Round 1's Claude finish time preceded round 2's start | `review.md` | Claude | Rejected: the times are those each reviewer reported, kept as reported. |
| D5 | In scope | Low | "Studio sends no CORS headers" and the web app's `localStorage` are code state in Architecture | `docs/architecture/build-your-own-app.md` | Claude | Rejected: the same-origin proxy without CORS is the maintainer's decision of 2026-12-15 for this guide, so it is the design; `localStorage` is stated as the reference app's behavior, which the guide teaches from. A change of either is follow-up T007 or a web app change. |
| D6 | Out of scope | | No test sends query parameters the document would check; the download is absent under `vitepress dev` | `docs/status/build.md`, `docs/.vitepress/config.mjs` | Claude | Already a Build status gap; C7 rejected. |

Verdict: pass. Follow-ups from review: none; T006 to T008 come from the briefing.

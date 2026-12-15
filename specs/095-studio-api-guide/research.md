# Research: Studio API guide

## The router before and after the route list

A scratch script, not committed, imported the router of `f88886ad` (the
branch base) next to the new one and compared their answers, with the two
`/v1` paths that `handle-request.ts` used to match itself added in front of
the old router. The corpus combined 9,225 paths (each route with valid,
non-UUID, upper-case UUID, empty and encoded parameters; percent-encoded
literals; invalid encodings; trailing slashes; one segment more and one less;
version numbers `0`, `01`, `999999999`, `1234567890`, `-1`; rest paths with
empty and encoded segments), six methods, 22 bodies (valid and invalid bodies
of every operation, none, `{}`, and the server's not-JSON, too-large and
invalid-multipart markers) and six `after`/`archived` query combinations.

Result: 7,306,200 requests compared, 0 differences. A planted difference
(the old side accepting `/v1/%61rtifacts`) produced 132 differences, so the
comparison can fail.

## Where each guide statement comes from

| Statement | Read in |
| --- | --- |
| Sign-in answers a 64-hex token, the username and `expiresAt`, seven days later | `apps/studio/src/app/accounts.ts`, `src/domain/api.ts` (`bearerToken`) |
| Any route but sign-in refuses a missing, unknown or expired token with 401 `unauthenticated` | `src/app/handle-request.ts`, `src/app/accounts.ts` (`personOf`) |
| Sign-out ends the token; `user-password` ends every token of the account | `handle-request.ts`, `src/main.ts`, `src/app/accounts.ts` |
| Streams stop when the token stops signing anyone in | `src/main.ts` (`personOf` before each send) |
| Studio listens on `127.0.0.1` only and sends no CORS header | `src/main.ts` (`hostname`, no `access-control` header anywhere in `apps/studio/src`) |
| The web app keeps the session in `localStorage` under `quatilo.session` and forgets it on any `unauthenticated` | `apps/studio-web/src/adapters/page/session.ts`, `main.tsx` |
| The proxy passes `authorization` and `content-type`, returns `content-type`, `content-disposition`, `x-content-type-options` and `cache-control: no-store`, streams the answer, buffers a request body up to 10,100,000 bytes, checks an upload's permission first, and has no idle timeout | `apps/studio-web/src/adapters/proxy.ts`, `src/main.ts` |
| Streams: `: connected`, `event: changed`, `event: ready`, comment every 15 s, `id:` and JSON `data:` on activity | `apps/studio/src/main.ts` |
| The web app reconnects after 1, 2, 4… up to 30 s, calls a stream stale after 45 s of silence, and reads again on open and on each change | `apps/studio-web/src/domain/live.ts`, `adapters/page/follow.ts` |
| Activity resumes from the last applied position and ignores older ones | `apps/studio-web/src/adapters/page/follow-events.ts`, `src/domain/artifact-events.ts` |
| Mockup: allowlisted static tags and attributes, inline `data:` images only, a CSP meta, `sandbox=""`, `referrerPolicy="no-referrer"`, `srcDoc` | `apps/studio-web/src/adapters/page/mockup-document.ts`, `mockup.tsx` |
| An unknown component is shown as data | `apps/studio-web/AGENTS.md`, `src/adapters/page/fields.tsx` |
| Upload limit 10,100,000 bytes per request; file limits are Studio's | `apps/studio/src/main.ts`, `src/domain/library-file.ts` |
| The web app imports only `react`, `react-dom` and `parse5` and no Quatilo package | `apps/studio-web/package.json`, `test/manifest.test.ts`; a copy was built alone (see below) |

## The checks fail on planted defects

| Planted defect | Result |
| --- | --- |
| `FlowRun.ordinal` removed from the document | 23 Studio tests fail: `ordinal is not documented` |
| `/catalog` removed from the document | the route test fails: `undocumented: ["GET /catalog"]` |
| `Session.username` documented as an integer | 185 Studio tests fail |
| `GET /catalog` removed from Studio's route list | the route test fails: `notServed: ["GET /catalog"]`, and the routing tests |
| A route `/artifacts/{artifact}/{step}` added to the list | the overlap test fails, with the routing tests |

## What the shape check exercises

A temporary log of the harness's exchanges (removed again) showed 26 of the
29 routes answered by Studio's synthetic tests, 70 route and status pairs in
all. The three streams are checked only as documented event streams, and no
harness test calls `POST …/launches/{launch}/decisions`; the launch object is
checked separately, from `launchesOf`, in `test/openapi.test.ts`. The upload
refusals 413 and 422 are not exercised through the harness.

## The Studio web app on its own

`git archive HEAD apps/studio-web` extracted the folder alone into a scratch
directory with no parent repository. There, `bun install` installed its 13
packages, `bun src/main.ts build-assets` built the page, and
`bun src/main.ts serve --studio http://127.0.0.1:59998 --port 59997` served
`/` (200, HTML) and answered `/api/catalog` with 502 `unreachable`, as its
proxy does when Studio is down. Its own tests were not run in the copy.

## Pages captured

In a disposable Bahamut browser, from `vitepress preview` of the built site:
"Build your own app" at 1440 and 390 pixels wide (whole page), and at 1440 the
changed parts of Studio ("Studio API"), Decisions (the new entry) and Build
status (the Studio entry and the gaps). The download answered 200 with
`text/yaml`, and a build with `DOCS_BASE=/quatilo/` linked it under the base.

# Implementation Plan: The Studio web app

**Git Branch**: `008-studio-web` | **Feature Directory**: `specs/008-studio-web` | **Date**: 2026-12-08 | **Spec**: [spec.md](./spec.md)

**Input**: Feature specification from `specs/008-studio-web/spec.md`

## Summary

A new app, `apps/studio-web`, is the Studio web app: a React page bundled by Bun and a small Bun server that serves it and passes every call under `/api/` to Studio's API, so the browser talks to one origin (research R1, R2). The page reaches Studio only through one port, `StudioApi`, whose HTTP adapter the page builds; every decision it shows, from which piece draws a field to what the live indicator says, is a pure function of the domain with fast tests (research R3). The design-system components and styles are copied into the app, so a copy of the folder is a whole app (research R4). `quatilo up` starts it as a third process (research R6), and Studio's step response names the fields the step declares (research R7).

- **Web app domain**: the API's bodies as the page reads them, routes, fields (labels, values, input parsing, required inputs), the step page's model (header, banner, sections, buttons with their notes, rule progress, history), the artifacts list and start options, the wording of every refusal code, the live state, and the server's arguments.
- **Web app port**: `StudioApi`, every operation of the API contract the page uses plus the updates stream, with an HTTP adapter over a given `fetch`, an in-memory fake and one contract suite (research R5).
- **Web app adapters**: the HTTP adapter; the page (`src/adapters/page/`): the React screens, the component map, the copied kit and styles, the browser entry and the relay used by standalone pages (research R8); the bundle builder; the proxy to Studio.
- **Web app composition**: `src/main.ts serve --studio <url> [--host] [--port]` builds the page, serves `/`, `/app.js`, `/app.css` and `/standalone`, and passes `/api/*` to Studio.
- **Studio**: the step response gains `step.fields`, the names of the fields the step declares in its flow run's copy of the flow, and `step.skills`, as `GET /flows` names them.
- **CLI**: `quatilo up` gains `--web-port` (4320) and `--web-host` (`127.0.0.1`) and starts the web app.
- **Found while walking the flow**: a revision round named an added field with underscores in all three attempts, since neither Studio's fixed instructions nor the problem it reports said what a safe name is; both now say it (`apps/studio/src/domain/round.ts`, `fields.ts`). The example workspace's `.opencode/.gitignore`, which the Runner and `quatilo up` require, was missing from `main`, since it ignores itself; it is committed.
- **Proof**: fast tests; the contract suite on the HTTP adapter against a real Studio on the development database; pages rendered from recorded responses; the `idea` flow walked in the disposable browsers through a standalone page relayed to a real `quatilo up` (research R8).

## Technical Context

**Language/Version**: TypeScript and Bun 1.4.5 (see `docs/architecture/decisions.md`)

**Primary Dependencies**:

- `react` and `react-dom` 19.3.1, with `@types/react` and `@types/react-dom` 19.3.0 for type checks, in `apps/studio-web` only; React is decided for the web app in `docs/architecture/decisions.md` (MIT, compatible with Apache-2.0).
- `Bun.build` bundles the page and its CSS when the server starts, as the dashboard does; `Bun.serve` serves it and `fetch` passes calls to Studio; no other bundler or framework (research R2).
- No new dependency in Studio or the CLI.

**Storage**: none in the app. The browser keeps the session's token and username in `localStorage`; the server keeps nothing.

**Testing**:

- Fast tests (`apps/studio-web/test/`): the domain with values; the `StudioApi` contract suite on the fake; the app's manifest declares no database library and no Quatilo package (SC-006).
- Integration tests (`apps/studio-web/test/integration/`), which may import adapters: the session's handling (`src/adapters/page/session.ts`), on the fake with an in-memory storage: a sign-in kept, a wrong password and an unreachable Studio told apart, a sign-out that clears the storage, and a later `unauthenticated` answer that clears the session and returns to sign-in; the `StudioApi` contract suite on the HTTP adapter against Studio started as a process on the development database, recreated first as Studio's integration tests do, with a fixture workspace of form steps and no model call; the server, started as a process, serves the page and passes calls to a stand-in Studio, keeps a stream silent for longer than Bun's default idle timeout open, and closes the call to Studio when the client goes away; the page's two effectful loops, performing a reaction plan (`src/adapters/page/reaction.ts`) and following the updates (`src/adapters/page/follow.ts`), run on the fake with a held save, a refused save, a stream that ends and a fake clock (SC-004, SC-005); the relay answers and streams a request; and the page's screens rendered to HTML from recorded responses (`react-dom/server`) (SC-003).
- Studio: its domain test of the step view checks `step.fields`; the CLI: its argument and `up` tests with fakes cover the web app's options, port checks, start and stop.
- Browser evidence, outside `bun run check`: the `idea` flow walked in the disposable browsers against a real `quatilo up`, each screen captured at 1440 and 390 px (SC-002).

**Critical invariants**:

- CI-001 (only the caller's own input): `test/domain/fields.test.ts` builds the input's shown value only from `input`; the proof replaces it with a value from `history` or `reactions` and sees the test fail. The render test of an open step with another person's reaction snapshot checks the snapshot never appears.
- CI-002 (save before react): `test/domain/step-page.test.ts` checks the reaction plan (`reactionPlan`) lists every unsaved changed input of the current version before the reaction, leaves out drafts of another version, and refuses to react while one is invalid; `test/integration/reaction.test.ts` runs `performReaction` on the fake with a save held pending and checks no reaction is sent until it resolves, and none after a refused save. The proof drops the saves from the plan, then makes `performReaction` react without awaiting them, and sees each test fail.
- CI-003 (unknown component shown): `test/integration/page.test.tsx` renders a field of component `rating` and finds its name, value and the note; the proof removes the fallback from the map's lookup and sees the test fail.
- CI-004 (never live after silence): `test/domain/live.test.ts` feeds a message and then 46 seconds of ticks and expects `stale` and a reconnect; `test/integration/follow.test.ts` checks the follow loop opens a new stream and reads again after it; the proof removes the limit and sees them fail.

**Target Platform**: current desktop and mobile browsers; the server on macOS and Linux with Bun.

**Project Type**: web app (React page and a small Bun server) in the monorepo.

**Performance Goals**: none beyond refetching a step within a second or two of a signal; Studio checks its revision every second.

**Constraints**: only the public API; English interface; usable at 390 px; no network in the browsers used for evidence.

**Scale/Scope**: the Pilot's handful of people; screens: sign in, artifacts, an artifact, a step, a version of the step's history.

## Constitution Check

Gate: must pass before Phase 0 research. Re-check after Phase 1 design.

- **I. Platform, Not Methodology**: pass. Fields are drawn from each version's structure through the component map; no flow, step or field name is in the app's code. The fixtures used in tests are data.
- **II. AI Builds, People Decide**: pass. The app only sends a person's actions; Studio records and decides every reaction, and the buttons follow the `actions` Studio returns (FR-009). Agents have no path through the app.
- **III. Only Approved Work Runs**: not applicable; the app runs nothing.
- **IV. Deterministic Validation**: pass. Every acceptance criterion is a fast test, an integration test or the scripted browser walk; failure paths (refusals, stale versions, unreachable Studio, an expired session, a silent stream, an invalid number) have tests.
- **V. Safe Effects in Production**: not applicable.
- **VI. Isolated, Least-Access Agent Sessions**: not applicable; the app starts no session.
- **VII. Open, Vendor-Neutral and API-First**: pass. The app is the reference client and uses only the public API (FR-021), the same as any company's app; the one API change is public and documented.
- **VIII. Evidence Over Claims**: pass. The browser walk is labeled as driven through a relay outside the browser; what it proves and what it does not is stated in the PR.
- **IX. Simplicity and Small Steps**: pass. One new app with one port; no router, state library or CSS framework; components copied, not a new shared package (research R4).

Owning component: the Studio web app for every screen behavior; Studio for `step.fields`; the `quatilo` CLI for starting the app.

## Project Structure

### Documentation (this feature)

```text
specs/008-studio-web/
├── plan.md
├── research.md
├── data-model.md
├── quickstart.md
├── contracts/
│   ├── web.md           # the web app's command, routes and the standalone relay
│   ├── api-change.md    # step.fields
│   └── cli.md           # quatilo up's new options
├── checklists/requirements.md
└── tasks.md
```

### Source Code (repository root)

```text
apps/
├── studio-web/                      # new
│   ├── package.json  tsconfig.json  AGENTS.md
│   ├── src/
│   │   ├── domain/
│   │   │   ├── api.ts               # the API's bodies, ApiRefusal and its guard
│   │   │   ├── route.ts             # hash routes
│   │   │   ├── fields.ts            # labels, shown values, input drafts and parsing
│   │   │   ├── step-page.ts         # the step page's model and the reaction plan
│   │   │   ├── artifacts.ts         # list rows and start options
│   │   │   ├── refusal.ts           # plain words for each refusal code
│   │   │   ├── live.ts              # the live state
│   │   │   └── command.ts           # the server's arguments
│   │   ├── ports.ts                 # StudioApi
│   │   ├── adapters/
│   │   │   ├── http-studio-api.ts   # StudioApi over fetch, the stream parsed from SSE
│   │   │   ├── proxy.ts             # passes /api/* to Studio
│   │   │   ├── bundle.ts            # builds the page with Bun.build
│   │   │   └── page/
│   │   │       ├── main.tsx         # browser entry
│   │   │       ├── relay.ts         # fetch for standalone pages
│   │   │       ├── reaction.ts      # performs a reaction plan through StudioApi
│   │   │       ├── follow.ts        # follows the updates stream with the live state
│   │   │       ├── App.tsx  screens/*.tsx  fields.tsx  kit/*.tsx
│   │   │       ├── styles/*.css     # copied tokens, base, elements, components, layout, review; app.css
│   │   │       └── page.html
│   │   ├── testing/
│   │   │   ├── studio-api.fake.ts  studio-api.contract.ts  fixtures.ts
│   │   └── main.ts                  # serve
│   └── test/
│       ├── domain/*.test.ts  studio-api.contract.test.ts  manifest.test.ts
│       └── integration/
│           ├── studio-api.contract.test.ts  studio.ts   # Studio as a process on the dev DB
│           ├── server.test.ts                           # main.ts serve and the proxy
│           ├── reaction.test.ts  follow.test.ts  relay.test.ts
│           └── page.test.tsx                            # screens rendered from fixtures
├── studio/src/domain/view.ts        # step.fields; test/domain/api.test.ts
└── cli/src/domain/command.ts, src/app/up.ts, test/*   # --web-port, --web-host, the third process

specs/007-studio/contracts/api.md    # step.fields
docs/architecture/studio.md          # "Read a step" names the declared fields
docs/status/build.md                 # the web app is built; CLI starts it
docs/contributing/how-we-work.md     # running the app by hand and capturing it
AGENTS.md, apps/cli/AGENTS.md, apps/studio/AGENTS.md
biome.json                           # lints and formats .tsx
scripts/check-architecture.ts        # reads .tsx imports with a TSX transpiler
```

**Ports**: `StudioApi` in `apps/studio-web/src/ports.ts`; adapter `src/adapters/http-studio-api.ts`; fake `src/testing/studio-api.fake.ts`; suite `src/testing/studio-api.contract.ts`; tests `test/studio-api.contract.test.ts` (fake) and `test/integration/studio-api.contract.test.ts` (adapter against Studio).

**Structure Decision**: one new app beside the dashboard, with the page as an adapter that calls the domain and the port, as the dashboard's page does; there is no `src/app/`, since the only effects are the port's calls, which the page makes in the order the domain's plans say, through two small adapter functions with integration tests on the fake (research R3).

## Complexity Tracking

| Violation | Why Needed | Simpler Alternative Rejected Because |
|-----------|------------|-------------------------------------|
| Three small functions with effects, `performReaction`, `followUpdates` and the session's handling, live in the page adapter (`src/adapters/page/`) rather than in `src/app/`, and their tests sit in `test/integration/` though they need no infrastructure | `docs/architecture/code.md` forbids an adapter to import `src/app/`, and the page, an adapter, is the only caller; the browser has no composition point of its own, `src/main.ts` being the server's | A browser composition point in `src/main.ts` would mix the server and the page in one file; moving the functions to `src/app/` would leave the page unable to call them. The domain still holds every decision they perform, and the end of this exception is a browser composition point in the layout, should a later spec need one |

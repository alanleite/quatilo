# Research: The Studio web app

## R1. Where the app lives and how it reaches Studio

**Decision**: a new app, `apps/studio-web`, with its own server, `src/main.ts serve --studio <url> [--host <h>] [--port <n>]`. The server serves the page and passes every request under `/api/` to Studio, with the path after `/api`, the method, the body, `authorization` and `content-type`, and streams the answer back, the updates stream included. It switches off the idle timeout for a passed call, since Bun closes a connection idle for 10 seconds by default and Studio's keep-alive comes every 15, and passes the browser's abort signal to the call, so a closed page closes its stream to Studio.

**Rationale**: Studio listens on `127.0.0.1` and sets no cross-origin headers; one origin for the page and the API needs no change to Studio and works the same for a company that copies the app. The server is the only part that knows Studio's address.

**Alternatives considered**: cross-origin headers in Studio (a Studio setting the API contract does not have, and the browser would need Studio's address); serving the page from Studio (Studio would carry a client, against "every client uses the same API").

## R2. Building the page

**Decision**: `Bun.build` bundles `src/adapters/page/main.tsx` with its CSS when the server starts, minified, with `process.env.NODE_ENV` defined as `production`; the server keeps the JavaScript and the CSS in memory and serves `page.html` with links to them. `/standalone` serves the same page with both inline and the relay switched on.

**Rationale**: the dashboard already builds its page this way; Bun is decided and bundles TSX and CSS with no other tool. A start-time build keeps the repository free of build output.

**Alternatives considered**: Vite or another bundler (a new cross-cutting tool for nothing Bun lacks); a committed build (drifts from the source).

## R3. Layers of a browser app

**Decision**: the domain holds every decision as pure functions: routes, field labels and values, input parsing, the step page's model with each button's state and note, the rule's progress, the reaction plan, refusal wording, the live state. The page (`src/adapters/page/`) is an adapter, like the dashboard's page: it renders the domain's models with React, keeps drafts and the live state in React state, and calls `StudioApi`. Its two sequences with effects are small functions that take the port, so they run on the fake in integration tests: `performReaction` saves each input of the plan and reacts only when every save was accepted, and `followUpdates` opens the stream, reads again on each `open` and `changed`, feeds the live state, and opens a new stream when the live state asks. There is no `src/app/`.

**Rationale**: `docs/architecture/code.md` forbids adapters from importing use cases and keeps one composition point per module; the browser entry composes only the HTTP adapter and the page, so a use-case layer would have nothing to compose with. Keeping decisions in the domain keeps them in fast tests, and the page thin.

**Alternatives considered**: use cases passed to the page as props from a browser composition point (a second `main` for the browser, which the layout does not allow, and no decision would move out of the domain).

## R4. The design-system components

**Decision**: copy into `src/adapters/page/kit/` the components the screens use: `AppShell`, `Breadcrumb`, `PageHeader`, `ReviewLayout`, `DocBlock` with `CommentThread`, `CommentTrigger` and `CommentComposer`, `ReviewerPanelFrame` with `ReviewerRow`, `StepNav`, `Button`, `Tag`, `Chip`, `Avatar`, `Field`, `TextInput`, `Textarea`, `FeedbackMessage` and `Card`, with their message lookup reduced to English strings; and into `src/adapters/page/styles/` the CSS of tokens, base, elements, components, layout and review, prefix `cz-` kept, trimmed to the selectors those components use. App-only pieces, such as the rule's meter and the unknown component's box, go in `app.css`.

**Rationale**: the maintainer asked for the app to be built from the maintainer's own components and to be copyable as one folder; a shared `packages/ui` would be a new shared package with one user, which `docs/architecture/decisions.md` keeps small, and a copied app would lose it.

**Alternatives considered**: a `packages/ui` (later, when a second client needs it; Releases places "optional UI components" in the first release); writing new components (the maintainer asked for these).

## R5. The StudioApi port

**Decision**: one port, a record of functions, each taking the token where the API needs one and answering the body or an `ApiRefusal` value (`{ kind: "api-refusal", status, code, message, problems }`; status 0 and code `unreachable` when Studio does not answer): `signIn`, `catalog`, `flows`, `startFlowRun`, `artifacts`, `artifact`, `step`, `saveInput`, `comment`, `react`, `retry`, and `updates`, an async iterable of `open`, `alive` and `changed` that ends when the stream ends or the given abort signal fires. The HTTP adapter takes a base URL and a `fetch` function and reads the stream with `fetch`, since an `EventSource` cannot send the token's header; it treats SSE comment lines as `alive`.

The contract suite runs on a workspace of form steps, with no skills, so it needs no model: signing in, a wrong password, an unknown token, flows, starting a flow run on a new and on an existing artifact, `flow-run-going`, reading a step with its declared fields and actions, saving an input that only its author reads, a stale version, an invalid number, a comment, `no-revision-skill`, `round-not-failed`, an approval that finishes a step and opens the next, `step-finished` afterwards, `not-found`, and a `changed` signal after a write. The fake implements exactly that.

**Rationale**: the page needs nothing else; reading a version and its files is covered by the step's history and the file list (files' content is out of scope).

## R6. `quatilo up` starts the app

**Decision**: `quatilo up` gains `--web-port <n>` (4320 by default) and `--web-host <address>` (`127.0.0.1` by default), checks the web port is free on `--web-host`, as the others are on `127.0.0.1`, and differs from them, starts `bun apps/studio-web/src/main.ts serve --studio http://127.0.0.1:<port> --host <web-host> --port <web-port>` after Studio, stops it with the rest, treats its exit like Studio's or the Runner's, and prints `Studio web app: http://<web-host>:<web-port>`.

**Rationale**: the maintainer opens one address after `quatilo up`; the host option lets an operator open it on the local network without changing Studio's loopback binding.

## R7. Declared fields in the step response

**Decision**: `GET /flow-runs/{id}/steps/{step}` answers `step.fields`, the names of the fields the step declares in the flow run's copy of the flow, in order, and `step.skills`, `{ start?, revision? }` as `GET /flows` names them. The page marks any field of a version that is not in `step.fields` as added by AI, and offers request revision only when `step.skills.revision` is set, since `actions` also leaves it out while a required input is empty.

**Rationale**: the flow run keeps its own copy of the flow; comparing with `GET /flows`, which reads the workspace's current files, would be wrong once a flow file changes. The change is one line in Studio's view and is public.

## R8. Evidence in browsers with no network

**Decision**: `/standalone` serves one HTML file with the script and the styles inline and `window.__QUATILO_RELAY__` set. In that mode the page's `fetch` is the relay: each request is queued in `window.quatiloRelay` with an id, and a driver outside the browser reads the queue, sends each request to a real web app server, and answers it, streaming the updates stream's lines as they come. The driver, which runs on the developer's machine with the disposable browsers' tools, is not part of the repository, since it depends on that machine's tools; the repository holds the relay, with a test, and the page. The walk is evidence for the pull request, not a check: it is not part of `bun run check`, and repeating it needs such a driver. For states a real run cannot be made to show on demand, such as a failed round or a silent stream, the driver answers with a recorded response it changed, and says so.

**Rationale**: the disposable browsers have no network, as the developer's rules require, so a page cannot reach any server; the relay keeps the page, its HTTP adapter and the server's proxy real, and moves only the bytes.

**Alternatives considered**: screenshots of a page filled with fixtures only (proves the drawing, not the flow); a browser on the developer's machine (not allowed).

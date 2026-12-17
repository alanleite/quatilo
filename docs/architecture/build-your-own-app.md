---
pageClass: entries-page
---

# Build your own app

How a company builds its own client of Studio on the same API the Studio web app uses. Why every client shares one API, and what the API offers, is in [Studio](/architecture/studio#studio-api); this page is what an app does with it.

## The contract

**The OpenAPI document**\
Studio's API is described by an OpenAPI 3.1 document kept with Studio's code: [download `studio-openapi.yaml`](/studio-openapi.yaml). It lists every operation with its method, path, parameters, whether it needs a token, its request and response bodies, its errors and which operations answer server-sent events. Studio's list of the routes it serves and the document are checked against each other, so the document and the Studio of the same release agree. Build an app against the document of the release it talks to.

**Errors**\
Every refusal answers `{ "error": { "code", "message", "problems"? } }`, with the code's status as the document lists it. An app decides by `code` and may show `message`. A 500 `defect` means Studio failed and the write may or may not have happened: read again before asking again.

## Signing in

**A token per session**\
`POST /sessions` with a username and password answers a token, the username and `expiresAt`. Every other call sends `Authorization: Bearer <token>`. A token ends when it expires, when the app calls `DELETE /sessions`, and when an operator replaces the account's password, which ends every token the account holds, as [Studio](/architecture/studio#extension) describes.

**Handling 401**\
Any call may answer 401 `unauthenticated`, also a stream that opens again after its token ended. The app forgets the token and asks the person to sign in again; the Studio web app does exactly that on any `unauthenticated` answer.

**Where the token lives**\
The Studio web app keeps the session in the browser's `localStorage` under `quatilo.session`, dropped when it expires. Any script running on the app's origin can read it there, so an app that keeps it the same way runs no script it does not trust on its origin; a script injected there holds the person's access until the token ends. An app may instead keep the token in memory, so each tab signs in, or keep it on its own server and add the header in its proxy.

**HTTPS outside the machine**\
Studio listens only on `127.0.0.1`. When people reach the app from another machine, the app's server is the way in, and the password and token cross the network on every call, so it serves the app over HTTPS.

## A proxy on the app's origin

**Why a proxy**\
Studio sends no CORS headers, so a browser page cannot call it from another origin. The app's server serves the page and passes the API from the same origin, as the Studio web app's server passes `/api/*` to Studio.

**The reference**\
[`apps/studio-web/src/adapters/proxy.ts`](https://github.com/alanleite/quatilo/blob/main/apps/studio-web/src/adapters/proxy.ts), about a hundred lines, is the proxy to copy:

- It passes the path after `/api` with its query, the method and the body, and only the `authorization` and `content-type` headers; it follows no redirect.
- It returns Studio's status and body with `content-type`, `content-disposition` and `x-content-type-options`, and adds `cache-control: no-store`.
- It streams Studio's answer without buffering it, passes the browser's abort signal on, so a closed stream closes the call to Studio, and its server turns off the idle timeout for `/api/*`, so streams stay open.
- It reads a request body up to 10,100,000 bytes and answers 413 `file-too-large` beyond that. Before reading an upload, it asks Studio for the artifact's library with the same token, so a refused upload is never read.
- When Studio does not answer, it answers 502 with the code `unreachable`.

**A reverse proxy in front**\
A reverse proxy in front of the app's server must not buffer `text/event-stream` answers, and must keep a quiet connection open longer than the 15 seconds between keep-alives of the artifact and list streams. The activity stream has no keep-alive: a proxy that closes it makes the app reconnect from its last position.

## Following changes

**Three streams**\
Studio answers server-sent events on three routes. The browser's `EventSource` cannot send the token, so an app reads them with `fetch` and the `Authorization` header, splitting the body at blank lines, as [`http-studio-api.ts`](https://github.com/alanleite/quatilo/blob/main/apps/studio-web/src/adapters/http-studio-api.ts) does.

| Stream | Route | What it sends |
| ------ | ----- | ------------- |
| An artifact | `GET /artifacts/{artifact}/updates` | `: connected`, then `event: changed` with empty data after each change |
| The artifact list | `GET /v1/artifacts/updates` | `event: ready` once it follows the list, then `event: changed` with empty data |
| An artifact's activity | `GET /artifacts/{artifact}/events/stream?after={position}` | `: connected`, then each event after the position, as `id:` and JSON `data:` |

The artifact and list streams also send a comment line, starting with `:`, about every 15 seconds while nothing changes; the activity stream sends only its events. All three close when their token ends.

**A signal to read again**\
The artifact and list streams carry no content. The app reads the artifact, the step or the list again on each `changed` and each time a stream opens, so nothing that changed while it was closed is missed; a list follows the rules in [Studio](/architecture/studio#studio-api), "Following a list".

**Reconnecting**\
A connection can die without an error, so the app trusts what it hears: the Studio web app calls an artifact or list stream stale after 45 seconds without a line and opens a new one, waits 1 second after a closed stream, then 2, 4 and so on up to 30 seconds, and reads again once it opens.

**Resuming activity**\
The app reads `GET /artifacts/{artifact}/events` for the history and its `position`, then opens the stream after that position. It keeps the position of the last event it applied, opens the stream again after it, and ignores an event at or before it. An event type the app does not know is shown as data or skipped, never treated as an error.

## Writing

**Name the version, let the server decide**\
Each input, comment and reaction names the version the person saw, and a reaction also the library's selection revision; reading a step lists the actions the caller may take now. An app offers only those actions, and when a write is refused because the version or selection changed, it reads the step again and shows what changed. The rules are in [Studio](/architecture/studio#studio-api), "Every write names its version" and "The server decides".

**Reopening a step**\
Reading an artifact gives each finished step of its newest flow run a `reopen` object, `canReopen` with a `reason` when it is false, and reading such a step gives the same object and lists `reopen` among its actions. An app offers Reopen with a field for the reason only when `canReopen` is true, and shows the reason's message otherwise, such as a frozen artifact or an execution still running. `POST /flow-runs/{id}/steps/{step}/reopen` answers the new flow run, where the app takes the person next. A superseded run keeps `state: superseded` and `supersededBy`, and the new run's `reopened` names the run it came from, the step, the reason, who reopened and when; activity shows `step.reopened`, `version.approval-lost` and `pull-request.closed`, and a pull request merged or closed on the code host as `pull-request.merged` with `outside` or `pull-request.closed-outside`, as [Studio](/architecture/studio#reopening-a-step) describes.

**Saving inputs**\
The Studio web app saves an input when the person leaves the field, the step or the page, and before a reaction, asking for `keepalive` so a save sent as the page closes still arrives.

## Components

**The catalog and the component map**\
A version holds its own fields, each with a component name and props. The app renders each field through a map from component name to its own code, as the Studio web app's `fields.tsx` does, and reads `GET /catalog` only to know what components exist now; a recorded version never needs the catalog again. A field whose component the app lacks is shown as data, never dropped, as [Studio](/architecture/studio#the-catalog) requires.

**HTML in a version**\
The rules for showing a version's HTML are in [Studio](/architecture/studio#reviewing-html). The Studio web app's `mockup` component keeps them this way, and an app that shows HTML does the same:

- It fetches the file with the token through `GET /flow-runs/{flowRun}/steps/{step}/versions/{number}/files/{path}`.
- It parses the HTML and keeps only static tags and attributes, and images only as inline `data:` URLs.
- It adds the content security policy `default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'`.
- It shows the result in `<iframe sandbox="" referrerpolicy="no-referrer" srcdoc="…">`. The empty sandbox gives the frame an opaque origin and blocks scripts, forms, popups and navigation.
- It never puts the token, or anything else that grants access, in the frame or its address, and draws comment pins outside the frame.

It never renders a version's HTML in the app's own page, and never opens a version file on the app's origin, where a script could read the token.

## Files

**The library**\
An artifact's library is read with `GET /artifacts/{artifact}/files`, attached with a `multipart/form-data` `POST` holding `name`, `operationId` and `file`, downloaded with `GET /artifacts/{artifact}/files/{file}`, and considered or disregarded with `PUT …/consideration`. The document lists the size, count and type limits. An app makes one `operationId` per action and sends the same one when it repeats that action, so a repeated request returns the first outcome.

**Downloads**\
A link cannot carry the token, so the app downloads with `fetch` and the header and saves the bytes. Library downloads come with `Content-Disposition: attachment` and `X-Content-Type-Options: nosniff`, which a proxy keeps.

## Kinds of work

**Tags tell work apart**\
Reading an artifact and each summary of the versioned list carry the artifact's `tags`, the tags its flows gave it, as [Studio](/architecture/studio#the-parts) describes. An app that gives a kind of work its own interface, such as a short screen for a `hotfix` and a long one for a `long-term-plan`, decides by tag, never by the flow's name or the title, and shows a tag it does not know as plain text. `GET /v1/artifacts?tag=hotfix` lists only the artifacts that carry the tag; a text out of the tag format answers 400 `invalid-request`.

**Where the artifact has been**\
A summary's `flowRun` is the flow run going now when its `state` is `running`, since an artifact has at most one going and it is always the latest; otherwise it is the latest finished one. A superseded run is never the latest, since the run that superseded it is newer, and it is not among the finished ones. `finishedFlowRuns` lists every flow run that finished on the artifact, oldest first, with its flow and when it finished. `GET /v1/artifacts?finishedFlow=plan` lists the artifacts where `plan` finished, whatever runs on them now; `flow` instead filters by the flow of the current or latest flow run. Each tag change also reaches the artifact's activity as an `artifact.tags-changed` event.

## Navigation

The stages, boards and journey of the Studio web app come from `studio-navigation.json` in the workspace, or a bundled default, as [Studio](/architecture/studio#studio-api) describes in "The web app's navigation". It is the web app's file, not Studio's: the web app's server reads it and puts it in the page, and the API does not serve it. An app may read the same file, with the format its [bundled default](https://github.com/alanleite/quatilo/blob/main/apps/studio-web/src/adapters/page/navigation.json) and [`navigation.ts`](https://github.com/alanleite/quatilo/blob/main/apps/studio-web/src/domain/navigation.ts) show, or arrange its screens its own way from `GET /flows`.

## Starting from the Studio web app

**A self-contained folder**\
`apps/studio-web` holds the whole Studio web app: a React page and a small Bun server whose only packages are React, React DOM and parse5, with no other part of Quatilo. A company copies the folder from the source of the release it runs, whose `release.json` names its commit, so its calls match that Studio. In the copy, `bun install` and then `bun src/main.ts serve --studio http://127.0.0.1:4310` serve it, with `--workspace` for the navigation file and `--host` and `--port` for its address; its `tsconfig.json` extends the repository's base configuration, which the copy replaces with its own.

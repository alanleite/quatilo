# Contract: the Studio web app

## Command

```text
bun apps/studio-web/src/main.ts serve --studio <url> [--host <address>] [--port <n>]
```

- `--studio`: Studio's base URL, `http://` or `https://`, required.
- `--host`: where the app listens, `127.0.0.1` by default. `--port`: 4320 by default.
- Builds the page at start, prints `Studio web app: http://<host>:<port>` on standard error, and stops on SIGINT or SIGTERM.

| Exit code | Meaning |
| --------- | ------- |
| 0 | Stopped by SIGINT or SIGTERM |
| 1 | The page did not build, or a defect |
| 2 | Invalid arguments |

## Routes

| Route | Answer |
| ----- | ------ |
| `GET /` | The page: `page.html` with links to `/app.js` and `/app.css` |
| `GET /app.js`, `GET /app.css` | The built page |
| `GET /standalone` | One HTML file with the script and styles inline and the relay switched on (below) |
| any method `/api/<path>` | Passed to `<studio>/<path>` with the query, method, body, `authorization` and `content-type`; Studio's status, `content-type` and body come back, streamed, with no idle timeout, and the call to Studio is aborted when the browser goes away; 502 `{ "error": { "code": "unreachable", "message": "Studio does not answer" } }` when Studio cannot be reached |
| anything else | 404 |

The server keeps no state and reads no database.

## The page's routes

Hash routes, so the server serves one page:

| Hash | Screen |
| ---- | ------ |
| `#/sign-in` | Sign in |
| `#/` | Artifacts, with starting a flow |
| `#/artifacts/<id>` | One artifact, its flow runs and their steps, with starting a flow on it |
| `#/artifacts/<id>/launches/<launch>` | A launch's current phase, protection evidence and effects; records a decision against its current request |
| `#/flow-runs/<id>/steps/<step>` | A step |
| `#/flow-runs/<id>/steps/<step>/versions/<n>` | A version of the step's history, read only |

Home, stages and How it works are in [spec 014's navigation contract](../../014-app-cycle-view/contracts/navigation.md); `#/artifacts` with its filters and `#/archived` are in [spec 070's web contract](../../070-studio-web-parity/contracts/web.md).

The session is kept in `localStorage` under `quatilo.session` as `{ "token", "username", "expiresAt" }`.

## The relay of a standalone page

`/standalone` sets `window.__QUATILO_RELAY__ = true` before the page's script runs. The page then sends every API request through `window.quatiloRelay`:

- `pending()`: the requests not yet taken, each `{ id, method, path, headers, body }`, where `path` starts with `/api/`; taking them marks them taken.
- `answer(id, status, contentType, body)`: completes request `id` with a whole body (text).
- `open(id, status, contentType)`, `push(id, text)`, `end(id)`: complete request `id` with a body that arrives in pieces, as for the updates stream.

A request that the page's abort signal stops is dropped from the relay. The relay changes nothing else in the page.

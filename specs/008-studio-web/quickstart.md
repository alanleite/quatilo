# Quickstart: The Studio web app

## With `quatilo up`

```sh
bun run runner:image
bun run quatilo up --workspace examples/workspace --credentials <AI credentials folder>
# in another terminal
echo '<a password of 8 or more characters>' | bun run quatilo user add ana
```

`quatilo up` prints `Studio web app: http://127.0.0.1:4320`. Open it, sign in as `ana`, start the `idea` flow on a new artifact, write the idea and approve. The next step says AI is writing; when the version arrives the page shows it by itself. Answer the questions AI added, comment, request a revision, approve version 2, and the flow run is finished.

To open it from another machine on the local network, add `--web-host <this machine's address>` and, if needed, `--web-port <n>`.

## By hand, against a running Studio

```sh
bun apps/studio-web/src/main.ts serve --studio http://127.0.0.1:4310 --port 4320
```

## Checks

```sh
bun test apps/studio-web/test               # fast and integration tests of the app (integration needs the dev database)
bun run check                               # everything, with the dev database up and DATABASE_URL set
```

## Capturing the page in a browser with no network

Open `http://127.0.0.1:4320/standalone`, save it as one HTML file, load it in the disposable browser, and pass the requests it queues in `window.quatiloRelay` to `http://127.0.0.1:4320/api/…`, answering each as [the relay contract](./contracts/web.md#the-relay-of-a-standalone-page) says.

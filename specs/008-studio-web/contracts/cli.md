# Contract change: `quatilo up`

Changes [spec 007's command contract](../../007-studio/contracts/cli.md), which is updated in place:

```text
quatilo up --workspace <folder> --credentials <folder> [--data <folder>] [--port <n>] [--database-port <n>] [--web-port <n>] [--web-host <address>]
```

- `--web-port`: the Studio web app's port, 4320 by default; it must differ from `--port` and `--database-port`.
- `--web-host`: the address the web app listens on, `127.0.0.1` by default. Another address, such as the machine's address on the local network, lets other machines open the app; Studio itself stays on `127.0.0.1`, and the app passes their API calls to it.
- `up` exits 2 before starting anything when the web port is in use on `--web-host`, as for the other ports.
- After PostgreSQL, Studio and the Runner, `up` starts the web app with `--studio http://127.0.0.1:<port>`, and prints `Studio web app: http://<web-host>:<web-port>` with Studio's address; a wildcard host, `0.0.0.0` or `::`, prints as `127.0.0.1`.
- When the web app stops on its own, `up` stops the rest and exits 1, as for Studio and the Runner; Ctrl-C stops it with the rest.

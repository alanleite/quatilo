# Research

## Let Docker assign the external ports

**Decision**: Publish each declared port with Docker's `<host>::<container-port>` on the configured address; check the live binding before composing its URL.

**Evidence**: A throwaway container on a Linux server on the local network (Docker 29.10.1) used `--publish <LAN address>::3000`, with the server's private LAN address. Docker reported that address with port `32768` for `3000/tcp`. A local HTTP request to that address returned the URL from the process environment. After container removal the request failed.

**Alternative**: Picking a free socket before `docker run` can race a concurrent session or process. Binding a wildcard grants more access than requested.

## Hand the URLs to the existing entrypoint

**Decision**: For previews only, inspect the original image entrypoint and start a short shell gate as the container process. Read the assigned bindings in the adapter. Use a Docker exec as the configured container user to write the nonsecret URL assignments atomically into existing `/tmp` tmpfs. The gate exports them as literal name-value pairs and executes the original entrypoint with the original command as PID 1. The prototype used the same gate and atomic handoff with Python serving the inherited URL.

If the handoff fails, the gate never starts the app and the Runner removes the container. A Runner process killed before cleanup leaves that gated container to the existing orphan cleanup.

**Alternative**: Static `docker run --env` values cannot contain an allocation Docker makes at start. Starting OpenCode as a detached exec would change its process and exit tracking. Passing a host file needs another bind and a handoff that tolerates the mount's inode and permission behavior.

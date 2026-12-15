# Linux proof: the Runner's user on Linux

Spec 005, User Story 5, FR-029, SC-008 and research R10. This was recorded on 2026-12-07 on the maintainer's Linux server on the local network.

## What ran

| Item | Value |
| ---- | ----- |
| Date | 2026-12-07T20:49:32Z |
| Host | Linux 7.0.0-44-generic x86_64, Ubuntu 26.04.1 LTS |
| Docker | 29.10.1 (Engine, not Docker Desktop) |
| User | 1000:1000 (the maintainer's user) |
| Bun | 1.4.5, a temporary copy downloaded into `/tmp/quatilo-005-proof` and removed afterwards; nothing was installed |
| Repository | `git archive` of the branch at 4c2d966, unpacked into the same temporary folder |
| Image | `ghcr.io/anomalyco/opencode@sha256:43f16071…ba15a`, pulled by digest, `amd64` manifest of the index; removed afterwards |

The command was:

```sh
bun test ./apps/runner/test/integration/run-as-user.test.ts
```

## What it observed

```text
(pass) the session runs as the Runner's user: its files are deletable and a mode-600 key is readable [1185.25ms]

 1 pass
 0 fail
 11 expect() calls
exit: 0
```

The test does the following, with the Runner's own adapters and container spec:

1. It starts the container with `--user 1000:1000`, the read-only root, every capability dropped, no new privileges, `/tmp` as tmpfs and `HOME=/tmp/home`.
2. It checks that `id` inside the container prints `1000`, `1000` and `/tmp/home`, and that `opencode --version` runs as that user and prints `opencode v2.4.5`.
3. Through `docker exec`, it writes nested folders and files under `/run/output/files`, including a folder of mode 700. It then reads `/run/secrets/ai-providers/opencode-go`, a dummy key of mode 600 in a folder of mode 700, both owned by the maintainer's user.
4. It checks on the host that the files written are owned by `1000:1000`.
5. It removes the container and lists it again: the list is empty.
6. It deletes the run folder with the RunFolders adapter, `removed`, and checks that nothing is left.

After the run, `.runner-test/` was empty and no container with the label `quatilo.runner=1` was left.

## Control: the first Runner's options, as root

The same image was started without `--user`, with every capability dropped, which is how the spec 004 Runner starts it. It got a bind-mounted folder of the maintainer's user and a mode-600 key:

```text
mkdir: can't create directory '/out/deep': Permission denied
cat: can't open '/keys/k': Permission denied
```

Root without `CAP_DAC_OVERRIDE` can neither write into the engineer's folder nor read the engineer's mode-600 key. So on Linux the spec 004 options fail, and `--user` with the engineer's ids is what makes the run work. On macOS, Colima's file sharing hid this.

## What remains unverified

- No paid session ran on Linux. The proof covers the container's options and the file access, not a model call.
- Only Docker Engine on Ubuntu was tried. Rootless Docker, Podman and user-namespace remapping were not.
- The full check still runs on macOS only, as the spec's Out of Scope states.

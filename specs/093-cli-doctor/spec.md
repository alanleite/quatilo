# Feature Specification: `quatilo doctor` and the session image at install

**Feature Directory**: `specs/093-cli-doctor`

**Status**: Implemented

The platform operator (see [People](../../docs/product/people.md)) learns before starting anything whether
the machine can run Quatilo and what to do about each gap. `quatilo install`
no longer stops on a missing session image the operator had to pull by hand.
The CLI owns both behaviors; Studio, the Orchestrator and the Studio web app
only lend their existing offline workspace validation. The operator commands are in
[Distribution and upgrade](../../docs/architecture/distribution.md).

## User Scenarios & Testing

1. An operator runs `quatilo doctor` on a new machine. It prints one line per
   check, each `ok`, `warning` or `problem`, and every non-ok line ends with the
   exact fix. It exits 0 when no line is a problem and 1 otherwise; warnings
   alone do not fail it. Doctor changes nothing on the machine, except that
   `--pull` downloads the pinned session image.
2. The machine checks, always run:
   - Docker: the `docker` command exists, the daemon answers, and its server
     version is shown.
   - Disk: free space on the disk holding the data folder (`--data`, or the
     nearest existing parent when it does not exist yet). Below 2 GiB is a
     problem, below 10 GiB a warning.
   - Ports: Studio, the Studio web app and PostgreSQL ports (4310, 4320 and
     55433 by default, or the ones given with `--port`, `--web-port`,
     `--database-port` and `--web-host`) are free. A busy port recorded in the
     state of the installation in `--data` counts as that installation's and is
     not a problem; doctor does not ask which process holds it. Each port is
     tested by binding it on the address its service uses: `--web-host` for
     the Studio web app and the loopback address for the others. An
     installation does not record the web app's address, so without
     `--web-host` its port is tested on every IPv4 address (`0.0.0.0`). A port
     counts as the installation's only for the service it records it for, and
     two services resolved to the same port are a problem.
   - Session image: the image the Runner is pinned to is present in Docker,
     that is, Docker finds the pinned reference with its digest, as the Runner
     asks for it. `--pull` downloads exactly that digest when it is missing.
     While Docker is missing or silent the image line is a problem, with or
     without `--pull`.
   - On Linux, systemd user linger for the current user; without it a warning
     prints `loginctl enable-linger <user>` for the operator to run. The CLI
     never runs `sudo`.
   - On macOS, whether Docker starts at login: Docker Desktop's "start when you
     sign in" setting or Colima as a Homebrew login service. Otherwise a
     warning says how to turn either on and that Quatilo's services start at
     login, not at boot.
3. With `--data` naming an installation (its `installation.json`), doctor uses
   that installation's workspace, credentials and ports unless flags name
   others, and validates the workspace with the installed version's programs.
   It follows the services the installation's settings record, never a fixed
   list of programs: an installation without the Studio web app gets no port
   or validation line for it unless `--web-port` asks.
   An `installation.json` that cannot be read is a problem.
4. With `--workspace` and `--credentials`, or an installation (the flags win
   over the installation's folders). Giving only one of the two flags is
   refused with exit 2, like every other argument refusal:
   - Credentials: for each provider of the workspace's default and fallback
     models, the key file exists and is not empty: the file the workspace's
     `opencode.json` names under the mounted credentials folder when it names
     one, otherwise a file named after the provider. A name there that is not
     a plain file name is a problem. When `models.yaml` or `opencode.json`
     cannot be read, the credentials line is a warning and the workspace
     lines report why. The folder holds no `.env` or `.env.*` entry and no symbolic
     link, at any depth, the entries that make the Runner refuse every run. No
     key is ever printed and no provider is contacted.
   - Workspace: the workspace passes the same offline validation as Studio,
     the Orchestrator and the Studio web app run before an upgrade, plus the
     files `quatilo up` requires. Their problems are printed as the validators
     write them, the same lines `install` and `upgrade` print. The validators
     receive only the workspace, never the credentials folder. When the CLI
     running doctor has no such programs next to it, such as a lone bootstrap
     binary, the workspace check is a warning naming where to run doctor.
5. `quatilo install` checks that Docker answers and downloads the pinned
   session image when it is missing, after its argument checks, including the
   refusal of an existing installation folder, and before it creates the
   installation folder or starts any service. If Docker does not answer or the download fails, it
   stops with a message naming the image and the fix, and leaves nothing
   behind. The Runner still never pulls an image during a run.

## Acceptance

- Fast tests drive every check through fakes: each `ok`, `warning` and
  `problem` line, its fix, the exit code, the installation's ports, `--pull`
  success and failure, and argument refusals.
- The step `install` runs before creating its folder is tested with fakes for
  a present image, a successful download, a failed download, a silent Docker
  and a missing Docker command; only a ready image lets `install` go on. The
  disposable bundle test runs the real `install` with a Docker that does not
  answer and with a download that fails, and checks that each exits 2 without
  creating the installation folder, and that an existing folder is refused
  before Docker is asked anything.
- Each new port operation passes one contract suite on the fake and on the
  real adapter (Docker, processes, files and the machine facts).
- A real `doctor` run on this machine prints its lines and exits as the checks
  say; the output is attached to the pull request.

## Critical Invariants

- Doctor never prints the content of a credentials file.
- Doctor changes nothing on the machine without `--pull`, and `--pull`
  downloads only the pinned session image.
- `install` starts no service and creates no installation folder when the
  session image is missing and cannot be downloaded.

## Deployment Context

An operator's macOS arm64 or Linux x86-64 machine with Docker, before or after
`quatilo install`, run from a release bundle or from the repository
(`bun run quatilo doctor`). Doctor is local and read-only; the operator runs any
fix that needs administrator rights.

## Out of Scope

`status`, `logs`, `uninstall` and `init` (other pull requests); online checks
of AI keys or GitHub access; checking the Runner's configuration file, models
that individual flow steps or agents name, a workspace's own session image in
`models.yaml`, or the disk space inside Docker's virtual machine.

## Clarifications

Delegated mode, answered with the recommended answer (the maintainer's
distribution decisions of 2026-12-15 settle the direction):

- Q: Does `--data` default to `~/.quatilo` as for the other commands? A: Yes,
  for one convention across the CLI; without an `installation.json` there,
  doctor checks the machine only.
- Q: Which models need a credentials file? A: The default and fallback models
  of `models.yaml`; per-step and agent models are a follow-up.
- Q: Disk thresholds? A: Problem below 2 GiB, warning below 10 GiB, measured
  where the data folder lives.
- Q: How does install report the download? A: One line before and one after;
  the download itself is quiet.
- Q: Which validators? A: Studio, the Orchestrator and the Studio web app,
  which take only the workspace; the Runner's validator needs its
  configuration file and stays with `install` and `upgrade`.

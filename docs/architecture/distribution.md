---
pageClass: entries-page
---

# Distribution and upgrade

Quatilo runs on each machine from a versioned bundle. An operator updates one
installation with `quatilo upgrade`; configuration, workspaces, credentials and
data stay outside the bundle.

## Packages

Each release on GitHub holds a bundle for each supported operating system and
CPU, as [Versions and channels](#versions-and-channels) describes.
The bundle includes one compiled `quatilo` with its runtime and dependencies,
and the SQL files for database preparation. `quatilo serve` runs Studio,
Studio web, Orchestrator, Runner or the dashboard as a separate process.
`quatilo db prepare` applies the schema. Compatibility launchers at standalone
program paths delegate to the same executable. The Runner uses the host's
Docker daemon to run session containers.

Each bundle includes Quatilo's `LICENSE` and a generated `THIRD_PARTY_NOTICES`
with embedded package and font licenses and the pinned Bun runtime notices. Its
manifest covers both files. The notices identify the runtime input by SHA-256,
link to the revisions used to build it and cite a full license or notice text
for every component.

The release includes `release.json` with the version of a stable release, the
commit and its UTC time, the platforms and the asset digests.
The publisher uploads to a draft and makes it visible only after all bundles
are verified and complete and the upgrade check from the preceding published
version passes. It refuses a bundle whose notices are missing, cite a component
without its license text or come from a runtime other than the audited Bun
build, and it publishes only once the corresponding runtime source is
published. It does not replace published assets.
The client retrieves releases from the installation's configured GitHub
repository. It checks the repository, release identity, platform and digests
before executing a candidate. Public releases include `release.evidence`, a
GitHub artifact attestation covering the index and every bundle. The CLI uses
GitHub CLI (`gh`) to verify the index and its platform's archive against the
publishing repository, the release workflow, the ref it ran on and the release
commit. The ref is `refs/tags/<version>` for a stable release and
`refs/heads/main` for a test build. Missing or invalid provenance refuses the
installation or upgrade. Private
releases may rely on GitHub repository access and digests. For a version already
on disk, Quatilo checks the retained file digests before reuse.

## Versions and channels

Quatilo follows [Semantic Versioning](https://semver.org/). While the major
version is 0, a minor version may make incompatible changes.

| Channel | Release tag | GitHub release | Published by |
| ------- | ----------- | -------------- | ------------ |
| stable | `vMAJOR.MINOR.PATCH`, such as `v0.1.0` | a release marked Latest | pushing that tag on a commit of `main` |
| test | `release-<commit>` | a pre-release | each merge to `main` that changes more than `docs/` and top-level Markdown files |

Both channels go through the same build, verification, provenance and upgrade
check. A stable release's `release.json` and manifests carry its `version`; a
test build's do not. `quatilo --version` prints the version, or the test
build's `release-<commit>`, with the commit and its UTC time.

The release workflow refuses a version tag that is not `vMAJOR.MINOR.PATCH`
without suffixes, points at a commit outside `main`, is not greater than every
other published stable version, or names a commit another stable version
already publishes.

`quatilo install` installs the release next to the bootstrap binary and records
its channel: test for a `release-<commit>` build, stable otherwise.
`quatilo upgrade` takes the newest release of the installation's channel: the
highest stable version, or the most recently published test build. It never
picks a pre-release unless the installation follows the test channel or the
operator names one:

```sh
"$DATA/current/quatilo" upgrade --data "$DATA" --channel test
"$DATA/current/quatilo" upgrade --data "$DATA" --version v0.1.0
```

`--channel stable|test` switches the channel the installation follows and keeps
it for later upgrades. `--version` installs exactly one release, `vX.Y.Z` or
`release-<commit>`, without changing the channel. Neither combines with the
other or with `--from`.

An upgrade never installs an older release. By version when both releases have
one, otherwise by the commit's time, a channel whose newest release is older
than the installed one reports that the installation is already current. An
older release named with `--version` or `--from` is refused. A release of the
installed commit, such as the stable version of the test build in use, is
already current.

## Rebuilding with modified libraries

Each standalone executable embeds Bun, including LGPL-covered JavaScriptCore
and TinyCC. `THIRD_PARTY_NOTICES` accompanies the binaries with the license
terms. Recipients can modify the LGPL-covered libraries and reverse engineer
the combined work to debug those modifications.

The corresponding source is published from the same repository as the
binaries. Each pinned Bun revision has a permanent `runtime-sources-<revision>`
release holding `runtime-sources.tar.gz`: Bun with its patches and build
scripts, the WebKit files its JavaScriptCore build reads, TinyCC, and Bun's
MPL-2.0 crates, each at the revision the notices name, with a `SOURCES.md`
that lists them. The release workflow publishes it before the first bundle
that embeds that runtime. The `commit` field in `release.json` identifies the
Quatilo source.

Build on the target platform (macOS ARM64 or glibc Linux x86-64). Keep the
official Bun 1.4.5 on `PATH` to run both build scripts. Install the native
prerequisites in [Bun's build guide at the shipped revision](https://github.com/oven-sh/bun/blob/a7733435cf40429e3b35c36072769df2052b80f1/docs/project/contributing.mdx),
including LLVM 23.1, CMake, Ninja, ICU development files and the Rust nightly
fixed in Bun's `rust-toolchain.toml`. On Linux x86-64 also install NASM for
libjpeg-turbo. The local WebKit build on Linux links the host ICU, so build
with the ICU and glibc available on the machine that runs the result.
On macOS, set `export SDKROOT="$(xcrun --sdk macosx --show-sdk-path)"`
before running the build so the native host tools can find the SDK headers.
If linking `jsc` then fails with an undefined `std::__1::__hash_memory`, the
LLVM libc++ headers are newer than the SDK's libc++. Compile against the SDK's
headers by writing a `clang++.cfg` next to LLVM's `clang++` with the lines
`-nostdinc++` and `-isystem "$SDKROOT/usr/include/c++/v1"`, then rerun the
build.

With `release.json` in the current directory, check out Quatilo, Bun and Bun's
WebKit fork at their respective revisions:

```sh
commit=$(bun -e 'console.log((await Bun.file("release.json").json()).commit)')
git clone https://github.com/alanleite/quatilo.git quatilo-source
git -C quatilo-source checkout --detach "$commit"
git clone https://github.com/oven-sh/bun.git bun-source
git -C bun-source checkout --detach a7733435cf40429e3b35c36072769df2052b80f1
bun_source="$PWD/bun-source"
cd "$bun_source"
git init vendor/WebKit
git -C vendor/WebKit fetch --depth=1 https://github.com/oven-sh/WebKit.git d6375c72affe0f70222cdcb45012b10f0bf3a9d5
git -C vendor/WebKit checkout --detach FETCH_HEAD
```

The same revisions are in `runtime-sources.tar.gz`. To build from it instead
of the upstream repositories, extract it, use `runtime-sources/bun` as
`bun-source`, move `runtime-sources/webkit` to `bun-source/vendor/WebKit`,
move `runtime-sources/tinycc` to `bun-source/vendor/tinycc-local` in place of
the TinyCC clone below and still apply Bun's patch to it, and set
`GIT_SHA=a7733435cf40429e3b35c36072769df2052b80f1` for the Bun build, since the
archive carries no Git history. Clone Quatilo or use the source archive of its
`release-<commit>` tag.

Make the JavaScriptCore changes in `vendor/WebKit`, then run
`bun run build:release:local`. This builds the local WebKit and links it into
`build/release-local/bun`. To change TinyCC as well, apply Bun's patch to the
[pinned TinyCC fork](https://github.com/oven-sh/tinycc/tree/05f0fafaa3be31e31d7b4b5c17dc60f62c991171)
before making your changes, then pass the checkout to the same build:

```sh
git clone https://github.com/oven-sh/tinycc.git vendor/tinycc-local
git -C vendor/tinycc-local checkout --detach 05f0fafaa3be31e31d7b4b5c17dc60f62c991171
patch -d vendor/tinycc-local -p0 < patches/tinycc/tcc.h.patch
# Modify vendor/tinycc-local before running the next command.
bun run build:release:local --local-deps="tinycc=$PWD/vendor/tinycc-local"
```

From the Quatilo checkout, bundle every executable with the rebuilt runtime.
Use `platform=linux-x64` on Linux:

```sh
cd "$bun_source/../quatilo-source"
bun install --frozen-lockfile
platform=darwin-arm64
bun scripts/release-build.ts "$platform" relinked \
  --runtime "$bun_source/build/release-local/bun"
./relinked/studio validate --workspace examples/workspace
```

The resulting programs can be run directly from `relinked`. The published
`release.json` records the digests of the original downloads; those digests
cannot verify locally rebuilt executables. When building a bundle for another
platform, pass the Bun executable for that platform with `--runtime`; the
bundle records whether it matches the upstream runtime digest.
`--upstream-runtime` takes the official Bun executable for another platform
and refuses one whose digest differs from the audited upstream runtime; the
release workflow builds the Linux arm64 bundle this way on Linux x86-64.

## Checking a machine

`quatilo doctor` tells an operator whether a machine can run Quatilo before
anything starts, and what to do about each gap. It prints one line per check,
`ok`, `warning` or `problem`, and every line that is not `ok` ends with the
exact fix. It exits 0 when no line is a problem and 1 otherwise; warnings alone
do not fail it.

```sh
quatilo doctor --workspace /path/to/workspace --credentials /path/to/credentials
"$DATA/current/quatilo" doctor --data "$DATA"
```

It checks:

- **Docker**: the `docker` command exists and its daemon answers, with the
  server's version.
- **Session image**: Docker has the image the Runner is pinned to, by its
  digest. `--pull` downloads exactly that image when it is missing.
- **Disk**: the free space on the disk holding the data folder. Below 2 GiB is
  a problem and below 10 GiB a warning. Docker's own storage, such as a virtual
  machine's disk, is not measured.
- **Ports**: the Studio, Studio web app and PostgreSQL ports, 4310, 4320 and
  55433 unless `--port`, `--web-port` and `--database-port` name others, can be
  bound on the address each service uses: `--web-host` for the Studio web app,
  the loopback address for the others. An installation does not record the
  web app's address, so without `--web-host` its port is tested on every IPv4
  address. Two services given the same port are a problem.
- **Starting without a person**: on Linux, whether systemd lingers for the
  user, so the services start at boot without a login; otherwise it prints
  `loginctl enable-linger <user>` for the operator to run. On macOS, whether
  Docker Desktop's start at sign in setting or Colima's Homebrew login service
  starts Docker at login. The services of a macOS installation start at login,
  not at boot, so a Mac used as a server also needs automatic login.
- **Workspace**, with `--workspace`: the files `quatilo up` requires and the
  offline validation of Studio, the Orchestrator and the Studio web app, the
  same validation an upgrade runs. A lone bootstrap binary has no such
  programs next to it; doctor then warns and names where to run it.
- **Credentials**, with `--credentials`: the folder holds no `.env` or `.env.*`
  entry and no symbolic link at any depth, which make the Runner refuse every
  run, and holds a non-empty key file for each provider of the workspace's
  default and fallback models: the file the workspace's `opencode.json` reads
  from the mounted credentials folder, or a file named after the provider.
  Doctor never prints a key and never contacts a provider.

`--workspace` and `--credentials` go together. With `--data` naming an
installation, doctor checks that installation's workspace, credentials, ports
and the services its settings record, unless flags name others, and validates
the workspace with the installed version's programs. A busy port recorded in
the installation's state counts as the installation's. Doctor changes nothing
on the machine, except the download `--pull` asks for.

## Starting a folder

`quatilo init <folder>` creates `<folder>/workspace` and `<folder>/credentials`,
with no repository, network, Bun or npm: the CLI carries the default
workspace. The workspace holds the [standard flows](/product/workspace#the-standard-flows),
`feedback`, the catalog, `models.yaml`, `studio.yaml` and its round text, the
skills, the execution `implement` with its listener and example services,
`opencode.json` and `studio-navigation.json`. Its team lists the person who ran
`init`, under their operating system user name made into a username, with
every role the flows and execution name, so that person can finish every step
alone; edit the name and email and add the others. It has no plugin registry,
so it needs no plugin installed. `credentials` is readable only by its owner;
its README names the key file of each provider the default and fallback models
use. `init` refuses when either folder exists and is not empty, and never
replaces a file.

The workspace template embedded in the CLI also carries the built simulator
packages from the example workspace. `init --demo` adds that workspace's plugin
registry and installs those packages into `workspace/node_modules/`, where the
Orchestrator loads them. The command seeds disposable state in `demo-state/`
beside the workspace and requires that folder to be absent or empty. See
[Workspace quick start](/product/workspace#quick-start).

Run `quatilo up` or `quatilo install` inside that folder: when the current
folder holds `workspace` and `credentials`, `--workspace` and `--credentials`
default to them, and a given flag wins.

## Installing

Quatilo packages support Linux x64 and arm64 with glibc, and macOS arm64
(Apple silicon). Linux x64 uses a baseline CPU target that does not require
AVX. See [Windows through WSL2](#windows-through-wsl2) for experimental Windows
support. Use a login with launchd or the systemd user manager. On Linux, the
user manager needs to be running; enable linger for that user if the services
must start at boot without a login. Run [Docker](https://docs.docker.com/get-started/get-docker/)
locally. `quatilo install` downloads the Runner's pinned session image when
Docker does not have it, before it creates the installation folder, and stops
with the fix when Docker does not answer or the download fails. The Runner
itself never pulls an image during a run. Run [`quatilo doctor`](#checking-a-machine)
to check these prerequisites.

### The install script

The install script needs `curl`, `jq`, `tar`, `sha256sum` or `shasum`, and a
[GitHub CLI (`gh`)](https://cli.github.com/) whose `attestation verify`
supports `--bundle` and `--source-digest`. It runs as the current user, never
asks for administrator rights and does not install Docker.

```sh
curl -fsSL https://raw.githubusercontent.com/alanleite/quatilo/main/install.sh | sh
```

To read the script before running it:

```sh
curl -fsSL https://raw.githubusercontent.com/alanleite/quatilo/main/install.sh -o install.sh
less install.sh
sh install.sh
```

By default the script installs the newest stable version, the highest
`vMAJOR.MINOR.PATCH` release that is not a pre-release. `--channel test`
installs the newest `release-<commit>` build of `main` instead, and
`--version <tag>` installs exactly `vX.Y.Z` or `release-<commit>`. The two
options exclude each other. Without a stable version, the default refuses and
names `--channel test`. With `curl … | sh`, pass options after `sh -s --`, such
as `sh -s -- --channel test`.

Before running anything it downloaded, the script checks the archive's SHA-256
against `release.json` and verifies the GitHub provenance of both files, as
[Verifying a download](#verifying-a-download) shows. A missing `gh`, a release
without `release.evidence` or a failed verification stops it, and nothing
runs. Public releases need no GitHub token; `GH_TOKEN` or `GITHUB_TOKEN`, when
set, authenticates its GitHub API requests.

The installation root is `~/quatilo` unless `QUATILO_ROOT` sets an absolute
path. The script runs `quatilo init <root>` when the root has neither
`workspace/` nor `credentials/`, uses both when both exist and refuses a root
that has only one. `install/` holds the installation's data and its CLI. Other
options, such as `--no-studio-web` or `--port`, go to `quatilo install`;
`--data`, `--workspace` and `--credentials` are refused because the root sets
them. The script links `~/.local/bin/quatilo` to `install/current/quatilo`,
leaves an existing file or link there unchanged and warns when `~/.local/bin`
is not on the PATH. When `install/` already exists it installs nothing and
prints the upgrade command, `quatilo upgrade --data <root>/install`.

Open the Studio web app at `http://127.0.0.1:4320` unless you changed its
address or turned it off, sign in with the first account the CLI prints, and
put provider keys in `credentials/` as its README says.

### Windows through WSL2

Run the Linux install script in a WSL2 distribution with glibc. This path is
experimental. Enable [systemd in WSL](https://learn.microsoft.com/en-us/windows/wsl/systemd)
and use [Docker Desktop with the WSL2 backend](https://docs.docker.com/desktop/features/wsl/).
Keep the installation root and workspace on the Linux disk, such as under `~`,
not under `/mnt/c`. WSL does not start when Windows starts, so this suits a
development machine, not a server.

### Verifying a download

From the release's GitHub page, download `release.json`, `release.evidence`
and the archive for the machine: `quatilo-linux-x64.tar.gz`,
`quatilo-linux-arm64.tar.gz` or `quatilo-darwin-arm64.tar.gz`. Set `REPO` to
the release repository's exact `owner/repo`, `ARCHIVE` to the archive, `COMMIT`
to the `commit` in `release.json` and `REF` to the ref the release was built
from: `refs/tags/vX.Y.Z` for a stable version and `refs/heads/main` for a
`release-<commit>` build.

GitHub CLI needs a `.jsonl` filename for the verification bundle. Verify a
temporary copy of `release.evidence`:

```sh
(
  evidence_dir=$(mktemp -d) || exit 1
  trap 'rm -rf "$evidence_dir"' EXIT
  cp release.evidence "$evidence_dir/release-evidence.jsonl" || exit 1
  for file in release.json "$ARCHIVE"; do
    gh attestation verify "$file" --repo "$REPO" \
      --bundle "$evidence_dir/release-evidence.jsonl" \
      --signer-workflow "$REPO/.github/workflows/release.yml" \
      --source-ref "$REF" --source-digest "$COMMIT" \
      --signer-digest "$COMMIT" --deny-self-hosted-runners || exit 1
  done
) || exit 1
shasum -a 256 "$ARCHIVE" # or: sha256sum "$ARCHIVE"
```

Continue only when both attestations verify and the printed digest equals the
archive's `digest` in `release.json` after its `sha256:` prefix. A private
release carries no `release.evidence`; compare the digest with the
authenticated `release.json` instead. The install script does not install such
a release.

### Installing from a package

A workspace with a plugin registry needs its plugins: before installing
Quatilo, install the packages declared in `plugins/plugins.yaml`
into the workspace's `node_modules/`. Use `bun install` from the workspace when
its `package.json` lists the plugins. For the repository's example workspace,
follow its [simulator setup](https://github.com/alanleite/quatilo/tree/main/examples/workspace#try-the-workspace-with-simulated-plugins).
`init --demo` installs its embedded packages; the bundle does not install
dependencies for other workspaces. See
[Capability plugins](/architecture/orchestrator#capability-plugins).

Keep the verified files in one directory. For Linux x64, extract and start the
bootstrap binary:

```sh
tar -xOf quatilo-linux-x64.tar.gz quatilo > quatilo
chmod 700 quatilo
./quatilo install --data "$HOME/.quatilo" \
  --workspace /path/to/workspace --credentials /path/to/credentials
```

For another platform, substitute its archive. The installation requires a
new data directory and keeps the workspace and credentials in separate folders.
It registers Studio, Studio web, Orchestrator, Runner and the read-only dashboard
as local user services, each calling `current/quatilo serve <service>`. It
starts a dedicated PostgreSQL container with its own volume and loopback port.
The superuser's password stays in `postgres-password`, a file in the data
directory that only its owner can read. The container mounts it read only and
reads it through the official image's `POSTGRES_PASSWORD_FILE`, so neither the
`docker run` command line nor the container's settings carry the password.
Services receive their own database URLs from their private service
definitions, never as arguments. On macOS, keep the data directory in a folder
that Docker's virtual machine shares with the Mac; otherwise PostgreSQL cannot
read the file and does not start.
The dashboard listens only on `127.0.0.1`; `--dashboard-port` selects its port
(4360 by default). It has no login and is accessible to other users on the
same machine. It connects as its own database user, which can read every table
of the schema and write none; the installation generates its password and keeps
it with the others in the data directory. Without that password, schema
preparation creates the user unable to log in. `--port`, `--web-port`,
`--web-host` and `--database-port` choose the other addresses and ports.
`--no-studio-web` leaves out the Studio web app, as
[The Studio web app](#the-studio-web-app) describes.
The installed CLI is in the data directory under `current/quatilo`. Run in a
folder `quatilo init` created, `./quatilo install --data "$HOME/.quatilo"`
finds its `workspace` and `credentials`.
Use `--release-repository <owner/repo>` when installing from a different
repository than the one that built the bootstrap binary. The installation
follows the channel of the release it installed; see
[Versions and channels](#versions-and-channels).

The install command does not adopt an existing source tree, Docker Compose
installation or database. Provision a new installation separately.
If managed startup fails, the CLI attempts to stop the services and reports
whether the stop was confirmed. Installation files and the database are
retained for diagnosis; `install` still requires a new directory.

## The first account

When the installation's Studio has no account, `quatilo install` and
`quatilo up` create one through Studio's own account creation, right after the
database is prepared and before the services start. It is for the team member
whose username matches the operating system user, otherwise the first member
of the first team file. The CLI generates its password, prints the username and
password once and stores the password nowhere. Studio decides that no account
exists in the same transaction that creates it, so an installation with an
account gets none and nothing is printed. If the account cannot be created,
startup goes on and the CLI says how to create it. Create the other accounts,
or replace a password, with `user add <username>` and `user password <username>`
of the installed CLI, with `--data <folder>`.

## Inspecting an installation

Use the installed CLI and set `DATA` to its data directory. Without `--data`,
the CLI uses `~/.quatilo`.

```sh
"$DATA/current/quatilo" status --data "$DATA"
"$DATA/current/quatilo" logs runner --data "$DATA" --lines 50 --follow
```

`status` is read-only. It shows the CLI running it, as `quatilo --version`
prints it, and the active release: its version, or `release-<commit>` for a
test build, with the commit and UTC date. It also shows the
workspace and credentials folders, the recorded service units and states, the
installation's local URLs and ports, and the PostgreSQL container state. It
checks each recorded health URL; Studio's catalog must answer HTTP 401 without a
token. When the supervised Runner's local control socket can be identified,
status distinguishes an active Runner from a drain or a held Runner. The socket
does not distinguish busy from idle. A Studio web app that is off does not count
as a problem. Status exits 0 when the recorded installation is healthy and 1
when a check fails or the installation cannot be read.

`logs` takes a program name recorded by the installation, such as `studio`,
`runner` or `orchestrator`. `--lines` defaults to 100, and `--follow` streams
new entries until interrupted. On Linux it reads what the user can access in
journald for that unit. On macOS it tails the service's `.out.log` and
`.err.log` files in the data directory, showing up to that many lines per file.

On macOS a LaunchAgent runs the CLI's rotation at login and once an hour.
It copies files over 10 MiB and truncates them in place, keeping three older
copies per file. A file can exceed the threshold between runs, and lines
written between the copy and truncate can be lost. Services keep writing to the
same files throughout. On Linux journald handles retention. Rotation holds the
installation lock while it copies; an upgrade, configure or uninstall that
finds the lock busy reports it and can be run again. `quatilo upgrade` adds
the agent to a macOS installation that does not have it, after an upgrade or
when the installation is already current, and loads a recorded agent that
launchd no longer knows. If that step fails, upgrade exits 1 and running it
again retries.

## Removing an installation

```sh
"$DATA/current/quatilo" uninstall --data "$DATA"
```

Uninstall takes the installation lock and refuses while an upgrade or recovery
is unfinished. It lets the Runner finish its active work, then removes the
recorded user units or agents and the PostgreSQL container. Rerun it to finish
after a failed step; resources already removed are left alone.

The database volume and data directory (including state, versions, backups and
logs) stay, along with the separate workspace and credentials folders. Uninstall
prints what it kept and how to remove the retained installation data separately.

## Five-minute quick start

Complete a Feedback flow on a fresh local installation. Have Docker running and
the tools under [Installing from a package](#installing-from-a-package) ready.
First-time downloads can add time. This flow needs no AI key, code-host
credentials or simulator plugins.

1. Follow the installation instructions using the default workspace and leave
   the Studio web app enabled. Keep the first account's password private; the
   installer shows it once.
2. Open `http://127.0.0.1:4320` (or the Studio web address you chose) and sign in
   with that account.
3. In the sidebar, under **Learning**, open **Board** and choose **New feedback**.
   Under **What feedback did you receive?**, enter a sentence such as “The
   sign-in page was easy to find.”
4. Choose **Approve**. **Finished** confirms the approved version is complete.

The Feedback flow ends there. To choose what to run next, see the
[standard flows](/product/workspace#the-standard-flows).

## Configuring the installed Runner

To enable [session previews](/architecture/runner#session-previews), pass
`--preview-host <private-ipv4>` to `quatilo install`, or set or change it after
installation with `DATA` set to that installation's data directory:

```sh
"$DATA/current/quatilo" configure --data "$DATA" --preview-host 10.42.0.216
```

Use the Docker host's private IPv4 address on the intended LAN interface.
Installation without this option leaves previews disabled. Configuring just the
preview address does not need or change code host credentials.

`quatilo install` takes the Runner's code host credentials from the workspace's
private `.env`. To add or update them after installation, edit the same file and
apply the change, with `DATA` set to that installation's data directory:

```sh
"$DATA/current/quatilo" configure --data "$DATA"
```

Use `QUATILO_GITHUB_APP_ID`, `QUATILO_GITHUB_INSTALLATION_ID` and
`QUATILO_GITHUB_PRIVATE_KEY_FILE` together for a GitHub App, or use
`QUATILO_GITHUB_TOKEN` alone for a fine-grained token. Keep the App key at an
absolute path outside the workspace, provider credentials and Quatilo bundle.
The optional `codeHost.apiUrl` in the workspace's `orchestrator.yaml` selects
the API; GitHub is the default.

The installed Runner validates the proposed configuration locally before the
CLI replaces `runner.json` atomically. The command restarts only that Runner
and confirms the service is running and its local control socket answers.
It does not contact the code host to check authentication. Run it when the
Runner is idle: an ordinary restart interrupts active attempts. If the restart
cannot be verified, the validated configuration stays saved; check the Runner
service and rerun `configure`. Upgrades preserve the saved configuration.

## The Studio web app

The Studio web app is on by default. A company that uses only its own app on
the Studio API turns it off. With `quatilo install --no-studio-web`, the
installation registers no Studio web service, takes no port for it and checks
no address for it. `quatilo up --no-studio-web` starts everything else. The
installation's `installation.json` lists the services it runs; the Studio web
app is on exactly when it is listed. The file also keeps the web app's address,
from `--web-host` and `--web-port` or their defaults, while it is off. The
dashboard is always installed.

To turn it off or on later, with `DATA` set to the installation's data
directory:

```sh
"$DATA/current/quatilo" configure --data "$DATA" --studio-web off
"$DATA/current/quatilo" configure --data "$DATA" --studio-web on
```

Off stops the service, removes it from the service manager and from the
installation's health checks, and confirms the other services are healthy.
On uses the address the installation keeps, or `--web-host` and `--web-port`
when given. The address must be loopback or a wildcard and the port must be
free and different from Studio's, PostgreSQL's and the dashboard's. The
installed version validates the web app against the workspace before the
command registers and starts it and checks the installation's health. Running
either when the web app is already in that state changes nothing. To move a
running web app to another address, turn it off and on again. Each
`configure` run changes one setting and, like the other `configure` changes,
refuses while an upgrade or recovery is unfinished.

An installation runs the services its `installation.json` lists, so an
upgrade validates, stops, starts and checks only those, and a rollback
restores them as listed. An upgrade never turns the web app on, and turns it
off only when asked to.
`quatilo doctor` and `quatilo status` check only the services the installation
lists; `status` reports the web app off, and `quatilo logs` refuses it.

A unit stopped or disabled by hand in the service manager does not turn the web
app off: while `installation.json` lists it, an upgrade starts it. To upgrade
with the web app off at every step, add `--studio-web off` to the upgrade, run
with the CLI that conducts it, such as the target release's `quatilo` for an
installation whose CLI predates the optional web app, as
[Upgrading a machine](#upgrading-a-machine) describes:

```sh
./quatilo upgrade --data "$DATA" --from "$BUNDLE" --studio-web off
```

Before the upgrade validates, stops or starts anything, that CLI turns the web
app off as `configure --studio-web off` does, with the same checks. The upgrade
and a rollback then leave the web app out, and the installation keeps it off.
When the web app is already off, the option changes nothing. Like `configure`,
turning it off refuses while an upgrade or recovery is unfinished. If turning
it off fails, the upgrade does not start; when the web app is off but another
service is unhealthy, running the upgrade again upgrades. A CLI from before the
optional web app cannot read the settings this writes, so keep using the target
release's CLI until the upgrade succeeds.

## Upgrading a machine

Run `<data>/current/quatilo upgrade --data <data>`. A public release repository
does not need credentials. For a private repository, set `GH_TOKEN` to a
repository read token or use a GitHub CLI login that has the same access.
The command finds the newest complete release of the installation's channel,
or the release `--version` names, verifies it and prepares it alongside the
installed version. It coordinates only the services and database
created by that installation, as listed in its `installation.json`. Upgrade preserves existing service definitions.
Definitions that address standalone program paths continue through the
compatibility launchers. An installed service set does not gain a dashboard
on upgrade. If an existing dashboard service still names the components'
database user, migration provisions a private dashboard password in the data
directory. The dashboard uses it when the unchanged service starts.
If the PostgreSQL container still takes the superuser's password from its
environment, migration moves it to the password file after the dump: the
candidate writes `postgres-password` with the current password and recreates
the container from the same image on the same volume, so data and logins stay.
The earlier container waits under another name until the new one is ready, and
comes back if the new one does not start; the upgrade then restores the
previous version, which runs with either container.

To change the source later, run:

```sh
"$DATA/current/quatilo" configure --data "$DATA" \
  --release-repository example/quatilo
```

The command saves the GitHub `owner/repo` in `installation.json`; it does not
install a new version or restart services when only the source changes.

For a machine without GitHub access, download `release.json`, the archive
and, for a public release, `release.evidence` from the repository's Releases
page on another machine. Transfer the files into one directory. A signed
upgrade also needs `gh`. On an air-gapped machine, point
`QUATILO_ATTESTATION_TRUSTED_ROOT` to a trusted root file obtained separately
with `gh attestation trusted-root` on a connected machine. This replaces the
trust root `gh` would obtain online. Run:

```sh
"$DATA/current/quatilo" upgrade --data "$DATA" --from "$BUNDLE"
```

Here `DATA` is the existing installation directory and `BUNDLE` is the transfer
directory. `--from` uses the transferred files rather than querying Releases.
A binary built in the private release workflow also accepts an unsigned local
bundle for that same source; get its manifest from the authenticated channel.
If the installed CLI predates provenance or `--from`, independently verify the
release before extracting its `quatilo` as in
[Installing from a package](#installing-from-a-package), then run
`./quatilo upgrade --data "$DATA" --from "$BUNDLE"`.

A CLI that predates versions and channels reads only `release-<commit>`
releases that are not pre-releases, so it sees no newer release and cannot
read a versioned index. A CLI that predates three-platform release indexes
cannot read an index with Linux arm64. Upgrade such an installation once with
the CLI of the target release: download that release, verify it as described
in [Verifying a download](#verifying-a-download) or the trusted private package
procedure above, extract its `quatilo`, and run
`./quatilo upgrade --data "$DATA"`. The installation then follows the stable
channel. To keep its Studio web app from running during that upgrade, add
`--studio-web off`, as [The Studio web app](#the-studio-web-app) describes.

Before switching, the candidate's code validates the installation's workspace and
configuration without connecting to PostgreSQL. It checks the files and properties
its loaders read, including flows, rules, navigation, Runner and session
configuration. An invalid or unreadable file stops the upgrade before services
change and identifies the file and property that failed.

Offline validation checks session and plugin variable declarations but cannot
establish whether their values exist in the vault. The connected loaders and
the consumer check availability before use, as [Runner](/architecture/runner#session-variables)
and [Orchestrator](/architecture/orchestrator#capability-plugins) describe.

When an installation runs a Runner, the upgrade asks that local Runner to drain.
The Runner stops taking new work, records why it is stopping and lets active
attempts finish. The upgrade stops the drained process before switching.
`quatilo upgrade --force` instead asks it to cancel its active attempts and stop
without waiting for them to finish normally. The command confirms it has stopped
before switching; if it cannot safely control or confirm the Runner, it stops and
reports the problem. Other local services stop under their service manager before
the version changes. Their automatic startup is held while the version and
database may be out of step.

After the local services stop, the command writes a private PostgreSQL dump in
the installation's data directory. It aborts the update if the dump fails.
The candidate then applies migrations in order in the same transaction as their
history, using the same schema preparation as `quatilo up`. It refuses an
unknown database. A failed migration does not start the candidate; the command
checks the previous version's database history and restarts it if compatible.

The command switches to the new version, starts the installation's services and
checks their health. If startup or a health check fails, it restores the previous
version only when that version is compatible with the database's resulting state;
otherwise it stops and reports that operator recovery is required. It reports a
failed recovery. A concurrent or interrupted upgrade must not leave an unknown
state reported as success.

The upgrade never drops or restores the database. Code rollback does not undo a
committed migration, database writes or other effects. If the previous package
cannot use the resulting history, the operator uses the retained dump and the
reported installation state to plan recovery separately, as
[Restoring the previous installation](#restoring-the-previous-installation)
describes. Database hosts shared with other installations are outside this
command's coordination.

## Restoring the previous installation

An upgrade that succeeds stays in place even when a problem appears later:
`quatilo upgrade` refuses an older release, and a CLI can be unable to read the
settings a newer one writes. To return to the version that ran before the
upgrade, with its data as it was then, capture the installation right before
the upgrade and restore that capture. Everything written after the capture,
including all the work done on the new version, is lost. The commands below are
for an installation on Linux with systemd.

Set the installation's data directory, a new backup folder outside it on a disk
with room for a copy of the data and a database dump, and the credentials
folder. With the [install script](#the-install-script)'s default root:

```sh
DATA="$HOME/quatilo/install"
BACKUP="$HOME/quatilo-before-upgrade"
CREDENTIALS="$HOME/quatilo/credentials"
```

### Before the upgrade

Run these in the same shell, one at a time, and stop at the first error:

```sh
umask 077
ID=$(jq -r .id "$DATA/state.json")
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
mkdir "$BACKUP"
systemctl --user list-unit-files "quatilo-$ID-*" --no-legend > "$BACKUP/unit-files.txt"
systemctl --user stop "quatilo-$ID-*"
docker exec "quatilo-up-$ID" pg_dump -U quatilo -Fc quatilo > "$BACKUP/database.dump"
test -s "$BACKUP/database.dump"
tar -C "$(dirname "$DATA")" -cpf "$BACKUP/data.tar" "$(basename "$DATA")"
tar -C "$UNITS" -cpf "$BACKUP/units.tar" $(cd "$UNITS" && ls -d quatilo-"$ID"-*)
tar -C "$(dirname "$CREDENTIALS")" -cpf "$BACKUP/credentials.tar" "$(basename "$CREDENTIALS")"
awk '$2 == "enabled" {print $1}' "$BACKUP/unit-files.txt" | xargs -r systemctl --user start
```

The services stay stopped while the dump and the copies are taken, so the
three match. Stopping the Runner interrupts its active attempts; capture while
it is idle. The data copy holds `versions/`, `current`, `installation.json`,
`state.json` with the generated passwords, the Runner's configuration and
earlier dumps; `unit-files.txt` records which of the installation's units start
with the user manager. The last command starts only those again, so a unit an
operator disabled, such as the Studio web app's, stays stopped. The upgrade
drains a running Runner, so run it right after this, as
[Upgrading a machine](#upgrading-a-machine) describes. Keep the backup folder
until the new version is accepted.

### Restoring

Set the same three variables, then run, again one at a time:

```sh
umask 077
ID=$(jq -r .id "$DATA/state.json")
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
FAILED="$DATA.failed-$(date +%Y%m%d%H%M%S)"
systemctl --user stop "quatilo-$ID-*"
systemctl --user disable $(cd "$UNITS" && ls -d quatilo-"$ID"-*)
mv "$DATA" "$FAILED"
mkdir "$FAILED/units"
mv "$UNITS"/quatilo-"$ID"-* "$FAILED/units/"
tar -C "$(dirname "$DATA")" -xpf "$BACKUP/data.tar"
if [ -e "$FAILED/postgres-password" ] && [ ! -e "$DATA/postgres-password" ]; then cp -p "$FAILED/postgres-password" "$DATA/"; fi
mv "$CREDENTIALS" "$FAILED/credentials"
tar -C "$(dirname "$CREDENTIALS")" -xpf "$BACKUP/credentials.tar"
tar -C "$UNITS" -xpf "$BACKUP/units.tar"
systemctl --user daemon-reload
docker exec "quatilo-up-$ID" dropdb -U quatilo --force quatilo
docker exec -i "quatilo-up-$ID" pg_restore -U quatilo -d postgres --create --exit-on-error < "$BACKUP/database.dump"
awk '$2 == "enabled" {print $1}' "$BACKUP/unit-files.txt" | xargs -r systemctl --user enable --now
```

Stopping the services interrupts the Runner's active attempts. The upgraded
data directory, with the newer version's dump and its service definitions,
stays in `$FAILED` for diagnosis. The PostgreSQL container keeps running on its
volume throughout. An upgrade can recreate it to read the superuser's password
from `postgres-password`; the container then mounts that file from the data
directory, so the restore keeps the file, and the earlier version runs with
either container. `pg_restore --create` recreates the database with its
settings and grants as dumped. Database roles are outside the dump and keep the
passwords in `state.json`. To keep what was written between the capture and the
upgrade, restore the upgrade's own dump instead, the `database.dump` in a
`backup-*` folder of `$FAILED` that the upgrade printed.

Check the result:

```sh
readlink "$DATA/current"
systemctl --user list-units --all "quatilo-$ID-*"
curl -s -o /dev/null -w '%{http_code}\n' --retry 30 --retry-delay 2 --retry-connrefused "http://127.0.0.1:$(jq .port "$DATA/state.json")/catalog"
```

`current` names the earlier version's folder under `versions/`, the units
enabled before the upgrade are active and the others inactive, and Studio's
catalog answers `401`; the command retries for about a minute while Studio starts. When the restored CLI has `status` and `doctor`, run
them with `--data "$DATA"`. Then sign in to Studio, or through the company's
application, with an account that existed before the capture.

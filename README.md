# Quatilo

Quatilo is an open-source platform for teams to build software with AI while people make the decisions that matter. It provides building blocks and guarantees rather than prescribing a company process.

The project is in its foundations phase: the documentation, the harness, the shared event contracts, the fact log, the work queue, the Runner, Studio's API and the Studio web app exist, and the Orchestrator is being built. [Build status](docs/status/build.md) says what is built.

## Install a public release

With Docker running and `jq` and the GitHub CLI installed:

```sh
curl -fsSL https://raw.githubusercontent.com/alanleite/quatilo/main/install.sh | sh
```

It installs the newest stable version; `sh -s -- --channel test` installs the
newest build of `main`. See [Installing](docs/architecture/distribution.md#installing)
for supported platforms, options and manual verification.

## Try Studio with the Runner

With Docker running, `bun install` and `bun run runner:image`:

```sh
bun run quatilo init ../my-company
# put the provider key files ../my-company/credentials/README.md names in that folder
bun run quatilo doctor --workspace ../my-company/workspace --credentials ../my-company/credentials
bun run quatilo up --workspace ../my-company/workspace --credentials ../my-company/credentials
```

`init` writes the default workspace with a team of you, and a private credentials folder. `up` creates your account and shows its password once; run from inside that folder, as a release binary is, it needs neither flag. Studio's API then answers on `http://127.0.0.1:4310` and the Studio web app on `http://127.0.0.1:4320`; [the quickstart of spec 007](specs/007-studio/quickstart.md) shows a first flow run.

For a persistent installation, see [Distribution and upgrade](docs/architecture/distribution.md)
for installing, inspecting, updating and removing the bundled services.

## Preview the documentation locally

Install [Bun](https://bun.sh/) and run:

```sh
bun install
bun run docs:dev
```

For contributors: run the synthetic checks with `bun run check`. `bun run test:integration` needs Docker and the Runner's session image, but no provider credentials. `bun run test:integration:db` runs just the PostgreSQL integration tests that can run without Docker; it uses disposable local PostgreSQL 17 clusters when Docker is unavailable. See [How we work](docs/contributing/how-we-work.md).

## License

Quatilo is licensed under [Apache-2.0](LICENSE), except for components with
their own terms. See [NOTICE](NOTICE) for their credits and license locations.

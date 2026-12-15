# Contributing

Read [How we work](docs/contributing/how-we-work.md) for the Spec Kit flow,
checks, hooks and visual review. Follow our [Code of Conduct](CODE_OF_CONDUCT.md)
and use the [private security reporting process](SECURITY.md) for vulnerabilities.

Open an issue to discuss a feature or a substantial change before implementing
it. For a bug, describe the expected and observed behavior and how to reproduce
it. Keep pull requests focused and write documentation in English.

Install dependencies with `bun install`, then run `bun run check` before
requesting review; it needs no Docker, database, network or model provider.
In your pull request, explain what changed and how you verified it. External
contributors do not need accounts for the project's model reviewers; the
maintainer runs the required model reviews.

Open a pull request against `main`. The merge policy requires a passing
`check` job (synthetic and Docker integration tests) and approval from the code
owner, `@alanleite`. Outside collaborators need a maintainer to approve workflow
runs from forks on the public repository. See the
[merge gate](docs/contributing/how-we-work.md#checks).

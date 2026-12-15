# Writing docs

Documentation is always written in English.

## Choose the subject

The docs cover four subjects that share words such as spec, plan, approval and review, and each statement lives in one of them, on one page; the others link to it.

- `docs/product/`: what Quatilo delivers to a company, the final product, such as the Orchestrator watching the metrics of the company's app after a launch.
- `docs/architecture/`: how Quatilo's code works inside, the final design, such as events in PostgreSQL.
- `docs/status/`: where the project stands: [Build status](../status/build.md), with what is built on `main`, where the code still differs from the design, what the next spec builds and the known gaps of the current code, [Releases](../status/releases.md), the release plan, and [Updates](../status/updates.md), dated posts about where the project stands.
- `docs/contributing/`: how we build Quatilo, such as the maintainer approving each spec's plan. These files stay in the repository and are not part of the site.

The site has three parts, Product, Architecture and Status, and promotes the final vision: Product and Architecture describe the final product and design in the present tense, with no release, spec or state of the code. When a gap of the current code needs a rule, the design page states the rule as the target, such as the session container reaching the internet only, and Build status lists the gap. A rule that is itself about time stays on its page, such as an event contract frozen after its release.

User-facing terms are defined in [Concepts](../product/concepts.md), and implementation terms on the architecture page they belong to. The Hard rules in [`AGENTS.md`](../../AGENTS.md#hard-rules) are the checklist for every change to the docs.

## Create a page

Create a Markdown file in the folder of its site subject, Product, Architecture or Status, for example `docs/product/strategy.md`.
The corresponding URL will be `/product/strategy`. The home page stays at the root, in `docs/index.md`.

## Write an update

An update is a public post about where the project stands, such as a release closing. It lives in `docs/status/updates/`, named by year and month and a short slug, such as `2026-12-pilot.md`, with its date under the title. Add it at the top of [Updates](../status/updates.md) and under Updates in the sidebar.

An update states only what is on `main` when its pull request opens; work still in pull requests appears as next. It links to the page that holds each detail instead of restating it. A post describes the project on its date and is not changed afterwards, except to fix an error; Build status and Releases carry the current state.

## Add to the menu

In `docs/.vitepress/config.mjs`, add an item to the sidebar group of its subject in
`themeConfig.sidebar`. The top menu, `themeConfig.nav`, links to the first page of each subject:

```js
{ text: "Strategy", link: "/product/strategy" }
```

## Mermaid diagrams

Use a code block with the `mermaid` language:

````md
```mermaid
flowchart LR
  A[Idea] --> B[Discussion]
  B --> C[Next step]
```
````

The result:

```mermaid
flowchart LR
  A[Idea] --> B[Discussion]
  B --> C[Next step]
```

## Publishing

The docs workflow builds on every push to `main` and can also be run manually. For now its deployment is disabled, so the docs are not deployed; [How we work](how-we-work.md#checks) says how to turn it back on. To deploy, select **GitHub Actions** under **Settings > Pages > Source** and set the repository variable `PAGES_ENABLED` to `true`.

GitHub Pages for a private repository requires a paid GitHub plan. It is free for public repositories.

import { copyFile } from "node:fs/promises";
import { join } from "node:path";
import { withMermaid } from "vitepress-plugin-mermaid";

export default withMermaid({
  // The Studio API's OpenAPI document stays in Studio's folder, its only
  // source; the site offers a copy for download.
  async buildEnd(site) {
    await copyFile(
      join(site.root, "../apps/studio/openapi.yaml"),
      join(site.outDir, "studio-openapi.yaml"),
    );
  },
  title: "Quatilo",
  base: process.env.DOCS_BASE || "/",
  lang: "en-US",
  head: [
    [
      "link",
      {
        rel: "icon",
        type: "image/svg+xml",
        href: `${process.env.DOCS_BASE || "/"}favicon.svg`,
      },
    ],
  ],
  srcExclude: ["contributing/**"],
  mermaid: {
    theme: "base",
    fontFamily: "Geist Variable, ui-sans-serif, system-ui, sans-serif",
    fontSize: 16,
    themeVariables: {
      primaryColor: "#eaf1ff",
      primaryTextColor: "#172540",
      primaryBorderColor: "#2563eb",
      lineColor: "#2563eb",
      secondaryColor: "#f1f5ff",
      tertiaryColor: "#f7f9ff",
    },
    flowchart: {
      useMaxWidth: false,
      htmlLabels: true,
      padding: 18,
      nodeSpacing: 40,
      rankSpacing: 56,
      curve: "linear",
    },
  },
  themeConfig: {
    outline: false,
    nav: [
      { text: "Product", link: "/product/why", activeMatch: "^/product/" },
      {
        text: "Architecture",
        link: "/architecture/overview",
        activeMatch: "^/architecture/",
      },
      { text: "Status", link: "/status/build", activeMatch: "^/status/" },
    ],
    sidebar: [
      {
        text: "Product",
        collapsed: false,
        items: [
          { text: "Why Quatilo", link: "/product/why" },
          { text: "Components", link: "/product/components" },
          { text: "Concepts", link: "/product/concepts" },
          { text: "Workspace", link: "/product/workspace" },
          { text: "People and roles", link: "/product/people" },
          { text: "Guarantees", link: "/product/guarantees" },
          { text: "Non-goals", link: "/product/non-goals" },
        ],
      },
      {
        text: "Architecture",
        collapsed: false,
        items: [
          { text: "Architecture overview", link: "/architecture/overview" },
          { text: "Decisions", link: "/architecture/decisions" },
          {
            text: "Distribution and upgrade",
            link: "/architecture/distribution",
          },
          { text: "Code structure", link: "/architecture/code" },
          { text: "Artifacts", link: "/architecture/artifacts" },
          { text: "Runs", link: "/architecture/runs" },
          { text: "Communication", link: "/architecture/communication" },
          { text: "Runner", link: "/architecture/runner" },
          { text: "Studio", link: "/architecture/studio" },
          {
            text: "Build your own app",
            link: "/architecture/build-your-own-app",
          },
          { text: "Orchestrator", link: "/architecture/orchestrator" },
        ],
      },
      {
        text: "Status",
        collapsed: false,
        items: [
          { text: "Build status", link: "/status/build" },
          { text: "Releases", link: "/status/releases" },
          {
            text: "Updates",
            link: "/status/updates",
            items: [
              {
                text: "Closing the Pilot",
                link: "/status/updates/2026-12-pilot",
              },
            ],
          },
        ],
      },
    ],
  },
});

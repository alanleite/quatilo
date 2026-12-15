import { expect, test } from "bun:test";
import {
  Children,
  type ComponentProps,
  isValidElement,
  type ReactElement,
  type ReactNode,
} from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createHttpStudioApi } from "../../src/adapters/http-studio-api.ts";
import { knownComponents } from "../../src/adapters/page/fields.tsx";
import { Button } from "../../src/adapters/page/kit/elements.tsx";
import { MockupPreview } from "../../src/adapters/page/mockup.tsx";
import { ResolutionPanel } from "../../src/adapters/page/screens/ArtifactEvents.tsx";
import {
  type Comment,
  type ExecutionRunView,
  isApiRefusal,
  type Step,
} from "../../src/domain/api.ts";
import { stepPage, versionPage } from "../../src/domain/step-page.ts";
import { openStep } from "../../src/testing/fixtures.ts";

test("loaded mockups render only the matching file's pins on the current and historical version", async () => {
  const path = "mockup.html";
  const field = {
    name: "preview",
    component: "mockup",
    props: { label: "Proposed interface" },
    readOnly: true,
    required: false,
    value: path,
  };
  const files = [
    { path, size: 50 },
    { path: "other.html", size: 50 },
  ];
  const comment = (person: string, anchor?: Comment["anchor"]): Comment => ({
    id: person,
    field: field.name,
    person,
    text: `${person}'s review`,
    at: "2026-12-15T00:00:00Z",
    anchor,
  });
  const older = comment("bea", { file: path, data: { x: 0.2, y: 0.4 } });
  const newer = comment("ana", { file: path, data: { x: 0.3, y: 0.6 } });
  const base = openStep();
  const [first] = base.history;
  if (!first || !base.current) throw new Error("missing version fixture");
  const step: Step = {
    ...base,
    current: {
      ...base.current,
      fields: [field],
      files,
      comments: [
        newer,
        comment("cam", { file: "other.html", data: { x: 0.5, y: 0.5 } }),
        comment("dan"),
      ],
    },
    history: [{ ...first, fields: [field], files, comments: [older] }],
  };
  const current = stepPage(step, null, "ana", knownComponents, {});
  const history = versionPage(step, 1, knownComponents, "ana");
  if (!history) throw new Error("missing historical page");
  const requests: string[] = [];
  const api = createHttpStudioApi("/api", async (url) => {
    requests.push(url);
    return new Response(
      url.includes("/versions/2/")
        ? "<h1>Current design</h1>"
        : "<h1>Earlier design</h1>",
    );
  });
  for (const [page, version, heading, person, position, other] of [
    [current, 2, "Current design", "ana", "left:30%;top:60%", "bea"],
    [history, 1, "Earlier design", "bea", "left:20%;top:40%", "ana"],
  ] as const) {
    const review = {
      scope: String(version),
      files: page.files,
      comments: page.comments[field.name] ?? [],
      readFile: (file: string) =>
        api.versionFile("token", step.flowRun, step.step.id, version, file),
      ...(version === 2 ? { pick: () => {} } : {}),
    };
    const data = await review.readFile(path);
    if (isApiRefusal(data)) throw new Error(data.message);
    const markup = renderToStaticMarkup(
      <MockupPreview
        title="Proposed interface"
        path={path}
        review={review}
        loaded={{ data, refusal: null }}
      />,
    );
    expect(markup).toContain('sandbox=""');
    expect(markup).toContain(`&lt;h1&gt;${heading}&lt;/h1&gt;`);
    expect(markup.match(/class="app-mockup__pin"/g)).toHaveLength(1);
    expect(markup).toContain(`aria-label="Comment 1 by ${person}"`);
    expect(markup).toContain(`style="${position}"`);
    expect(markup).not.toContain(`by ${other}`);
    expect(markup.includes("Pick a point")).toBe(version === 2);
  }
  expect(requests).toEqual(
    [2, 1].map(
      (version) =>
        `/api/flow-runs/${step.flowRun}/steps/${step.step.id}/versions/${version}/files/${path}`,
    ),
  );
});

function resolutionButton(
  tree: ReactNode,
): ReactElement<ComponentProps<typeof Button>> | undefined {
  for (const node of Children.toArray(tree)) {
    if (!isValidElement<{ children?: ReactNode }>(node)) continue;
    if (node.type === Button && node.props.children === "Resolved")
      return node as ReactElement<ComponentProps<typeof Button>>;
    const found = resolutionButton(node.props.children);
    if (found) return found;
  }
}

test.each([202, 404])(
  "clicking Resolved sends the note and renders the Studio response (%i)",
  async (status) => {
    const run: ExecutionRunView = {
      id: "execution/1",
      execution: { id: "build", name: "Build", version: 1 },
      state: "stopped",
      kind: "partial",
      canResolve: true,
      startedAt: "2026-12-15T00:00:00Z",
      endedAt: null,
      restart: {
        canRestart: false,
        reason: { code: "stopped", message: "Resolve the merge first." },
      },
    };
    const note = "Confirmed the remaining pull request in the code host.";
    const requests: unknown[] = [];
    const api = createHttpStudioApi("/api", async (url, init) => {
      requests.push({ url, ...init });
      return status === 202
        ? Response.json({ requested: true }, { status })
        : Response.json(
            { error: { code: "not-found", message: "Run not found" } },
            { status },
          );
    });
    type Props = ComponentProps<typeof ResolutionPanel>;
    let resolution: Props["resolution"] = { note, status: null, busy: false };
    let reloaded = 0;
    const props: Omit<Props, "resolution"> = {
      run,
      artifact: "artifact/1",
      token: "test-token",
      api,
      setResolution: (next) => {
        resolution = typeof next === "function" ? next(resolution) : next;
      },
      reload: () => {
        reloaded += 1;
      },
    };
    expect(
      renderToStaticMarkup(
        <ResolutionPanel
          {...props}
          resolution={{ ...resolution, note: " " }}
        />,
      ),
    ).toMatch(/<button[^>]* disabled=""[^>]*>Resolved<\/button>/);
    const tree = ResolutionPanel({ ...props, resolution });
    expect(renderToStaticMarkup(tree)).toMatch(
      /<button[^>]*>Resolved<\/button>/,
    );
    const button = resolutionButton(tree);
    if (!button?.props.onClick) throw new Error("Resolve has no click handler");
    expect(button.props.disabled).toBe(false);
    await (button.props.onClick as () => Promise<void>)();
    expect(requests).toEqual([
      {
        url: "/api/artifacts/artifact%2F1/execution-runs/execution%2F1/resolve",
        method: "POST",
        headers: {
          authorization: "Bearer test-token",
          "content-type": "application/json",
        },
        body: JSON.stringify({ note }),
      },
    ]);
    expect(reloaded).toBe(1);
    const markup = renderToStaticMarkup(
      <ResolutionPanel {...props} resolution={resolution} />,
    );
    const confirmed = "Resolution recorded; waiting for the Orchestrator.";
    expect(markup.includes(confirmed)).toBe(status === 202);
    expect(markup.includes("This no longer exists, or never did.")).toBe(
      status === 404,
    );
  },
);

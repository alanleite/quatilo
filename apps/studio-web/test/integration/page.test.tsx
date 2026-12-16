// The page's screens rendered to HTML from recorded answers (T021): what each
// state shows and offers. No browser: react-dom/server renders the views.

import { expect, test } from "bun:test";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { App, SignInView, UiRoot } from "../../src/adapters/page/App.tsx";
import { knownComponents } from "../../src/adapters/page/fields.tsx";
import { VersionFiles } from "../../src/adapters/page/files.tsx";
import { type ListState, listStart } from "../../src/adapters/page/list.ts";
import { RenameTitle } from "../../src/adapters/page/rename.tsx";
import {
  archiveWith,
  runArchive,
} from "../../src/adapters/page/screens/Archived.tsx";
import { ArtifactView } from "../../src/adapters/page/screens/Artifact.tsx";
import {
  ArtifactEventsView,
  ChangeNav,
  ResolutionPanel,
} from "../../src/adapters/page/screens/ArtifactEvents.tsx";
import { ArtifactsView } from "../../src/adapters/page/screens/Artifacts.tsx";
import {
  LibraryHistory,
  LibraryPanel,
} from "../../src/adapters/page/screens/Library.tsx";
import { RerunPanel } from "../../src/adapters/page/screens/Rerun.tsx";
import {
  type StepHandlers,
  StepView,
} from "../../src/adapters/page/screens/Step.tsx";
import { VersionView } from "../../src/adapters/page/screens/Version.tsx";
import {
  loadVersionFiles,
  VersionFiles as RolloutFiles,
  visibleVersionFiles,
} from "../../src/adapters/page/screens/VersionFiles.tsx";
import { type Studio, StudioContext } from "../../src/adapters/page/studio.tsx";
import { isApiRefusal, type Json, type Step } from "../../src/domain/api.ts";
import { allActive } from "../../src/domain/artifact-list.ts";
import { latestRerun } from "../../src/domain/cycle.ts";
import { rerunClosed } from "../../src/domain/executions.ts";
import {
  type ReopenForm,
  reopenClosed,
  reopenExplanation,
  reopenOpened,
  reopenTyped,
  stepReopenOffer,
} from "../../src/domain/reopen.ts";
import type { Drafts } from "../../src/domain/fields.ts";
import { parseInput } from "../../src/domain/fields.ts";
import { stepPage, versionPage } from "../../src/domain/step-page.ts";
import {
  failedStep,
  finishedIdeaArtifact,
  finishedStep,
  flows,
  formStep,
  ideaArtifact,
  openStep,
  otherArtifact,
  pendingRevisionStep,
  readOnlyOpenStep,
  reopenableStep,
  reopenedArtifact,
  reopenEvents,
  reopenReason,
  reopenRefusals,
  supersededStep,
  uncountedStep,
  waitingStep,
  writingStep,
} from "../../src/testing/fixtures.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { asSummary } from "../../src/testing/summaries.ts";
import { password } from "../../src/testing/workspace.ts";

test("archive actions clear busy on success, refusal and rejection", async () => {
  for (const outcome of ["success", "refusal", "rejection"] as const) {
    const busy: boolean[] = [];
    const errors: (string | null)[] = [];
    let finish!: () => void;
    const pending = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const action = runArchive(
      true,
      async () => {
        await pending;
        if (outcome === "rejection") throw new Error("offline");
        return outcome === "refusal" ? "busy" : null;
      },
      (value) => busy.push(value),
      (value) => errors.push(value),
    );
    expect(busy).toEqual([true]);
    finish();
    await action;
    expect(busy).toEqual([true, false]);
    expect(errors.at(-1)).toBe(
      outcome === "success"
        ? null
        : outcome === "refusal"
          ? "busy"
          : "The request failed. Please try again.",
    );
  }
});

const html = (element: ReactElement) =>
  renderToStaticMarkup(<UiRoot>{element}</UiRoot>);

test("the UI root renders either selected theme", () => {
  expect(
    renderToStaticMarkup(
      <UiRoot theme="light">
        <p>Studio</p>
      </UiRoot>,
    ),
  ).toContain('data-theme="light"');
  expect(
    renderToStaticMarkup(
      <UiRoot theme="dark">
        <p>Studio</p>
      </UiRoot>,
    ),
  ).toContain('data-theme="dark"');
});

test("artifact activity shows execution failure, pull request and timeline", () => {
  const artifact = "artifact";
  const time = "2026-12-08T10:00:00Z";
  const state = {
    position: "3",
    events: [
      {
        position: "1",
        type: "execution-run.started",
        time,
        artifact,
        executionRun: "12345678-0000-4000-8000-000000000001",
        execution: { id: "build", name: "Build", version: 1 },
      },
      {
        position: "2",
        type: "execution-step.ended",
        time,
        artifact,
        executionRun: "12345678-0000-4000-8000-000000000001",
        step: "test",
        start: 1,
        outcome: "failed",
        need: null,
      },
      {
        position: "3",
        type: "pull-request.branch-updated",
        time,
        artifact,
        executionRun: "12345678-0000-4000-8000-000000000001",
        service: "api",
        number: 42,
        url: "https://example.com/pr/42",
      },
    ],
  } as const;
  const markup = html(<ArtifactEventsView state={state} status="" />);
  expect(markup).toContain("Build");
  expect(markup).toContain("test");
  expect(markup).toContain("failed");
  expect(markup).not.toContain("Attempt 1");
  expect(markup).not.toContain("12345678-0000-4000-8000-000000000001");
  expect(markup).toContain("PR #42 updated");
  expect(markup).toContain("Other activity");
  expect(markup).toContain('href="https://example.com/pr/42"');
});

test("execution shows per-step attempts and returns with workspace labels", () => {
  const base = {
    time: "2026-12-08T10:00:00Z",
    artifact: "a",
    executionRun: "r",
  };
  const state = {
    position: "6",
    events: [
      {
        ...base,
        position: "1",
        type: "execution-run.started",
        execution: { name: "Build" },
      },
      {
        ...base,
        position: "2",
        type: "execution-step.started",
        step: "build",
        start: 1,
      },
      {
        ...base,
        position: "3",
        type: "execution-step.ended",
        step: "build",
        start: 1,
        outcome: "failed",
        need: "retry",
      },
      {
        ...base,
        position: "4",
        type: "execution-step.sent-back",
        from: "build",
        to: "build",
        returns: 1,
        max: 2,
      },
      {
        ...base,
        position: "5",
        type: "execution-step.started",
        step: "build",
        start: 2,
      },
      {
        ...base,
        position: "6",
        type: "execution-step.ended",
        step: "build",
        start: 2,
        outcome: "done",
      },
    ],
  };
  const markup = html(
    <ArtifactEventsView
      state={state}
      status=""
      labels={[{ id: "build", label: "Implementation" }]}
    />,
  );
  expect(markup).toContain("Implementation");
  expect(markup).toContain("Attempt 1");
  expect(markup).toContain("Attempt 2");
  expect(markup).toContain("failed (retry)");
  expect(markup).toContain("returned to build");
});

test("execution history preserves the person's resolution note and acknowledgement", () => {
  const base = {
    artifact: "a",
    executionRun: "run",
    time: "2026-12-14T00:00:00Z",
  };
  const events = [
    {
      ...base,
      position: "1",
      type: "execution-run.started",
      execution: { id: "implement", name: "Implement", version: 1 },
    },
    {
      ...base,
      position: "2",
      type: "execution-run.stopped",
      kind: "merge-unknown",
      reason: "The code host did not answer.",
    },
    {
      ...base,
      position: "3",
      type: "execution-run.resolution-requested",
      person: "bea",
      note: "Checked the code host.",
    },
    { ...base, position: "4", type: "execution-run.resolved" },
  ];
  const markup = html(
    <ArtifactEventsView state={{ position: "4", events }} status="" />,
  );
  expect(markup).toContain(
    "bea: recorded a resolution: Checked the code host.",
  );
  expect(markup).toContain("Execution resolved");
  expect(markup).toContain("The code host did not answer.");
  expect(markup).toContain("Resolved");
});

test("a rollout hold offers the resolution action with its effect explained", () => {
  const markup = html(
    <ResolutionPanel
      run={{
        id: "run",
        execution: { id: "implement", name: "Implement", version: 1 },
        state: "stopped",
        kind: "resource-check",
        rolloutWait: { kind: "resource-check", reason: "Not configured" },
        reason: "Not configured",
        startedAt: "2026-12-15T00:00:00Z",
        endedAt: "2026-12-15T00:01:00Z",
        canResolve: true,
        restart: {
          canRestart: false,
          reason: { code: "execution-run-going", message: "Held" },
        },
      }}
      token="token"
      artifact="artifact"
      api={{ resolveExecutionRun: async () => ({ executionRun: "run" }) }}
      resolution={{ note: "Close the run", status: "", busy: false }}
      setResolution={() => {}}
      reload={() => {}}
    />,
  );
  expect(markup).toContain("Resolution note");
  expect(markup).toContain(">Resolved</button>");
  expect(markup).toContain("ends it without merging or launching");
});

test("activity keeps connection and empty states, and never links unsafe PR URLs", () => {
  expect(
    html(
      <ArtifactEventsView
        state={{ position: "0", events: [] }}
        status="Loading activity…"
      />,
    ),
  ).toContain("Loading activity");
  expect(
    html(
      <ArtifactEventsView
        state={{ position: "0", events: [] }}
        status="Activity disconnected; reconnecting…"
      />,
    ),
  ).toContain("No activity yet");
  for (const url of [
    "javascript:alert(1)",
    "data:text/html,x",
    "/relative",
    "not a url",
    "https://user:pass@example.com",
    null,
  ]) {
    const event = {
      position: "1",
      type: "pull-request.merged",
      time: "invalid",
      artifact: "a",
      executionRun: "run",
      number: 7,
      url,
    };
    const markup = html(
      <ArtifactEventsView
        state={{ position: "1", events: [event] }}
        status=""
      />,
    );
    expect(markup).toContain("PR #7 merged");
    expect(markup).not.toContain(`href="${url}"`);
    expect(markup).toContain("Unknown time");
  }
});

test("the Studio root selects the dark palette", () => {
  expect(html(<p>Studio</p>)).toContain('data-theme="dark"');
});

test("the app selects dark before and after sign-in", () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, "window");
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: { location: { hash: "" } },
  });
  try {
    for (const stored of [
      null,
      JSON.stringify({
        token: "fixture",
        username: "ana",
        expiresAt: "2099-01-01T00:00:00Z",
      }),
    ]) {
      const storage = {
        getItem: () => stored,
        setItem: () => {},
        removeItem: () => {},
      };
      const markup = renderToStaticMarkup(
        <App api={createFakeStudioApi()} storage={storage} now={() => 0} />,
      );
      expect(markup).toContain('data-theme="dark"');
      expect(markup).toContain(stored ? "Loading" : "Sign in");
    }
  } finally {
    if (previous) Object.defineProperty(globalThis, "window", previous);
    else Reflect.deleteProperty(globalThis, "window");
  }
});
const text = (markup: string) =>
  markup.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const noop = () => {};
const on: StepHandlers = {
  type: noop,
  leave: noop,
  comment: async () => true,
  react: noop,
  retry: noop,
  go: noop,
};
const run = ideaArtifact.flowRuns[0] ?? null;

test("library warns before upload and hides changes while archived", () => {
  const context = {
    api: createFakeStudioApi(),
    session: {
      token: "test",
      username: "ana",
      expiresAt: "2999-01-01T00:00:00Z",
    },
  } as Studio;
  const render = (archived: boolean) =>
    html(
      <StudioContext.Provider value={context}>
        <LibraryPanel artifact="a" archived={archived} />
      </StudioContext.Provider>,
    );
  const active = render(false);
  expect(text(active)).toContain(
    "Files are available to colleagues and AI models.",
  );
  expect(text(active)).not.toContain("AI rounds do not yet read these files.");
  expect(active).toContain('type="file"');
  const archived = render(true);
  expect(text(archived)).toContain("This artifact is archived");
  expect(archived).not.toContain('type="file"');
});

test("library history distinguishes round and person origins", () => {
  const markup = text(
    html(
      <LibraryHistory
        library={{
          selectionRevision: 0,
          files: [
            {
              id: "f",
              name: "result.txt",
              mediaType: "text/plain",
              size: 1,
              considered: true,
            },
          ],
          history: [
            { file: "f", person: "ana", action: "attached", at: "today" },
            {
              file: "f",
              person: null,
              round: "r1",
              action: "added",
              at: "today",
              flowRun: "flow",
              stepIndex: 0,
              version: 2,
            },
          ],
        }}
      />,
    ),
  );
  expect(markup).toContain("ana attached result.txt");
  expect(markup).toContain("Round r1 added result.txt");
  expect(markup).toContain("in a flow run, version 2");
});

test("current and historical version files show exact content safely and loading or errors", async () => {
  const files = [
    { path: "spec.md", size: 12 },
    { path: "rollout.json", size: 12 },
  ];
  const calls: unknown[][] = [];
  const api = {
    ...createFakeStudioApi(),
    versionFile: async (
      ...args: Parameters<ReturnType<typeof createFakeStudioApi>["versionFile"]>
    ) => {
      calls.push(args);
      return args[4] === "spec.md"
        ? `# Plan v${args[3]}\n\n<script>alert(1)</script>`
        : `{"flag":"<unsafe>","version":${args[3]}}`;
    },
  };
  const loaded = await loadVersionFiles(api, "token", "run", "step", 2, files);
  expect(calls.map((args) => args.slice(1))).toEqual([
    ["run", "step", 2, "spec.md"],
    ["run", "step", 2, "rollout.json"],
  ]);
  const current = openStep();
  const currentPage = {
    ...stepPage(current, run, "ana", knownComponents, {}),
    files,
  };
  const markup = html(
    <StepView
      step={current}
      run={run}
      page={currentPage}
      drafts={{}}
      dropped={[]}
      error={null}
      busy={false}
      on={on}
      versionFiles={loaded}
    />,
  );
  expect(markup).toContain("spec.md");
  expect(markup).toContain("rollout.json");
  expect(markup).toContain("&lt;script&gt;");
  expect(markup).not.toContain("<script>");
  expect(markup).toContain("&lt;unsafe&gt;");
  const historical = versionPage(current, 1, knownComponents, "ana");
  if (!historical) throw new Error("fixture");
  const earlier = await loadVersionFiles(api, "token", "run", "step", 1, files);
  const history = html(
    <VersionView
      step={current}
      version={{ ...historical, files }}
      go={noop}
      versionFiles={earlier}
    />,
  );
  expect(history).toContain("Plan v1");
  expect(history).not.toContain("Plan v2");
  expect(markup).toContain("Plan v2");
  expect(history).toContain("&lt;unsafe&gt;");
  expect(html(<RolloutFiles files={files} state={null} />)).toContain(
    "Loading",
  );
  const failed = await loadVersionFiles(
    {
      ...api,
      versionFile: async () => {
        throw new Error("secret");
      },
    },
    "token",
    "run",
    "step",
    2,
    files,
  );
  const failure = html(<RolloutFiles files={files} state={failed} />);
  expect(failure).toContain("Could not load");
  expect(failure).not.toContain("secret");
});

test("a late version load cannot replace the visible newer version", async () => {
  let finish!: (content: string) => void;
  const pending = new Promise<string>((resolve) => {
    finish = resolve;
  });
  const api = {
    ...createFakeStudioApi(),
    versionFile: async (
      _token: string,
      _run: string,
      _step: string,
      version: number,
    ) => (version === 1 ? pending : "new"),
  };
  const files = [{ path: "spec.md", size: 3 }];
  const old = loadVersionFiles(api, "token", "run", "step", 1, files);
  const newer = await loadVersionFiles(api, "token", "run", "step", 2, files);
  expect(visibleVersionFiles({ key: "v2", files: newer }, "v2")).toEqual(newer);
  finish("old");
  expect(visibleVersionFiles({ key: "v1", files: await old }, "v2")).toBeNull();
});

function step(
  data: Step,
  drafts: Drafts = {},
  dropped: { label: string; text: string }[] = [],
  busy = false,
) {
  return html(
    <StepView
      step={data}
      run={run}
      page={stepPage(data, run, "ana", knownComponents, drafts)}
      drafts={drafts}
      dropped={dropped}
      error={null}
      busy={busy}
      on={on}
    />,
  );
}

/** The button with this label, as markup, or undefined. */
const button = (markup: string, label: string) =>
  [...markup.matchAll(/<button[^>]*>([\s\S]*?)<\/button>/g)].find(
    (m) => text(m[1] ?? "").trim() === label,
  )?.[0];

test("step review identifies the considered files and explains invalidation", () => {
  const markup = step({
    ...openStep(),
    selectionRevision: 4,
    consideredFiles: [{ id: "opaque", name: "reference.pdf", size: 42 }],
  });
  expect(text(markup)).toContain("reference.pdf");
  expect(text(markup)).toContain("Selection unknown for this version.");
  expect(text(markup)).toContain(
    "Changing the selection invalidates reactions.",
  );
  expect(markup).not.toContain("sha256:");
});

test("generation selection is distinct from current and approved selections", () => {
  const original = openStep();
  if (!original.current) throw new Error("expected current version");
  const current = {
    ...original,
    consideredFiles: [{ id: "current", name: "current.txt", size: 1 }],
    current: {
      ...original.current,
      generationFiles: [{ id: "old", name: "generation.txt" }],
    },
  };
  const markup = text(step(current));
  expect(markup).toContain("generation.txt");
  expect(markup).toContain("current.txt");
  expect(
    text(
      step({
        ...current,
        current: { ...current.current, generationFiles: [] },
      }),
    ),
  ).toContain("No files selected for this version.");
  expect(
    text(
      step({
        ...current,
        current: { ...current.current, generationFiles: null },
      }),
    ),
  ).toContain("Selection unknown for this version.");
});

test("finished step displays generation and approved selections separately", () => {
  const original = finishedStep();
  if (!original.content) throw new Error("expected finished content");
  const markup = text(
    step({
      ...original,
      content: {
        ...original.content,
        generationFiles: [{ id: "generated", name: "generation.txt" }],
      },
      consideredFiles: [{ id: "approved", name: "approved.txt", size: 1 }],
    }),
  );
  expect(markup).toContain("generation.txt");
  expect(markup).toContain("Approved files");
  expect(markup).toContain("approved.txt");
});

test("a field whose component the map does not hold is shown with its name, value and a note (CI-003)", () => {
  const markup = step(openStep());
  expect(text(markup)).toContain("Confidence");
  expect(text(markup)).toContain("This app does not show the component rating");
  expect(markup).toContain("&quot;stars&quot;: 4");
});

test("missing historical mockup files leave the comment readable", () => {
  const original = openStep();
  const previous = original.history[0];
  if (!previous) throw new Error("missing historical version");
  const data = {
    ...original,
    history: [
      {
        ...previous,
        fields: [
          {
            name: "mockup",
            component: "mockup",
            props: { label: "Checkout" },
            readOnly: true,
            required: false,
            value: "checkout.html",
          },
        ],
        comments: [
          {
            id: "pinned",
            person: "ana",
            field: "mockup",
            text: "Move the total higher.",
            at: "2026-12-14T00:00:00Z",
            anchor: { file: "checkout.html", data: { x: 0.5, y: 0.5 } },
          },
        ],
        files: [],
      },
    ],
  };
  const version = versionPage(data, previous.number, knownComponents, "ana");
  if (!version) throw new Error("missing history view");
  const markup = html(
    <VersionView
      step={data}
      version={version}
      go={noop}
      readFile={async () => {
        throw new Error("missing file must not be fetched");
      }}
    />,
  );
  expect(text(markup)).toContain("HTML preview unavailable.");
  expect(text(markup)).toContain("Move the total higher.");
  expect(markup).not.toContain("<iframe");
  expect(markup).not.toContain("cz-comment-trigger");
});

test("AI's fields, the inputs it added, and the comments are shown; added fields are marked", () => {
  const t = text(step(openStep({ which: "Two" })));
  expect(t).toContain("Customers drop out at the payment step.");
  expect(t).toContain("Questions from AI");
  expect(t).toContain("Added by AI");
  expect(t).toContain("Is this web only?");
  expect(t).toContain("fields.json (812 B)");
});

test("an input shows the caller's own value only: never another person's input or snapshot (CI-001)", () => {
  const markup = step(openStep({ which: "Two" }));
  expect(markup).toContain('value="Two"');
  expect(markup).not.toContain("Ask finance");
  expect(markup).not.toContain("None yet");
  expect(markup).not.toContain("Two, no contract yet");
});

test("an empty required input disables sending; a typed value enables it", () => {
  const empty = step(openStep({ which: null, anaReacted: false }));
  expect(button(empty, "Approve")).toBeUndefined();
  expect(button(empty, "Send for review")).toContain("disabled");
  expect(text(empty)).toContain(
    "Fill Which partner did you talk to? before you react.",
  );
  const typed = step(openStep({ which: null, anaReacted: false }), {
    "which-partner": parseInput("text", "Two", 2),
  });
  expect(button(typed, "Send for review")).not.toContain("disabled");
  expect(typed).toContain('value="Two"');
});

test("a request shows only current and finished cards, with future steps in navigation", () => {
  const data = formStep(null);
  const request: Step = {
    ...data,
    step: { ...data.step, skills: { revision: "revise" } },
  };
  if (run === null) throw new Error("fixture");
  const journey = {
    ...run,
    steps: [
      ...run.steps,
      {
        id: "future",
        name: "Future step",
        state: "waiting" as const,
        version: null,
      },
    ],
  };
  const markup = html(
    <StepView
      step={request}
      run={journey}
      page={stepPage(request, journey, "ana", knownComponents, {})}
      drafts={{}}
      dropped={[]}
      error={null}
      busy={false}
      on={on}
    />,
  );
  expect(text(markup)).toContain("Future step");
  expect(text(markup)).not.toContain("Not available yet.");
  expect(markup).not.toContain("Open Future step");
  expect(markup).toContain("Your input");
  expect(markup).not.toContain("private until");
  expect(markup).not.toContain('aria-label="Approval"');
  expect(button(markup, "Send for review")).toContain("disabled");
  expect(text(markup)).toContain("Fill What is the idea? before you react.");
});

test("after a revision request that does not meet the rule, the step says so, lists it, and the button cannot repeat it (specs/011-reaction-feedback)", () => {
  const markup = step(pendingRevisionStep());
  const t = text(markup);
  expect(t).toContain(
    "You sent answers for review on version 2. It is recorded and counts toward the rule.",
  );
  expect(t).toContain("Still missing: 1 more person.");
  expect(t).not.toContain("Approval");
  expect(t).toContain("Sent for review");
  expect(button(markup, "Sent for review")).toContain("disabled");
  expect(button(markup, "Request revision")).toBeUndefined();
  expect(button(markup, "Approve instead")).toBeUndefined();
  expect(markup).toContain('role="status"');
});

test("changed answers can be sent again; a reaction that does not count says why", () => {
  const changed = step(pendingRevisionStep(), {
    "which-partner": parseInput("text", "Three", 2),
  });
  expect(button(changed, "Send updated answers")).not.toContain("disabled");
  expect(button(changed, "Approve")).toBeUndefined();
  expect(text(step(uncountedStep()))).toContain(
    "It is recorded but does not count toward the rule: you hold none of its roles.",
  );
});

test("a skill-free form step shows Approve once Studio lists it, and no revision", () => {
  const empty = step(formStep(null));
  expect(button(empty, "Approve")).toBeUndefined();
  const saved = step(formStep("An idea"));
  expect(button(saved, "Approve")).not.toContain("disabled");
  expect(button(saved, "Request revision")).toBeUndefined();
  expect(button(saved, "Send for review")).toBeUndefined();
  const cleared = step(formStep("An idea"), {
    idea: parseInput("textarea", "", 1),
  });
  expect(button(cleared, "Approve")).toContain("disabled");
  expect(text(cleared)).toContain("Fill What is the idea? before you react.");
});

test("an input version does not show the approval summary", () => {
  const t = text(
    step({
      ...openStep(),
      rule: {
        ...openStep().rule,
        counted: ["ana"],
        missingRoles: ["engineering"],
      },
    }),
  );
  expect(t).not.toContain("1 of 2");
  expect(t).not.toContain("engineering: needed");
  expect(t).not.toContain("Nobody with this role reacted yet");
});

test("a reviewable version still shows approval progress", () => {
  const markup = step(readOnlyOpenStep());
  expect(markup).toContain('aria-label="Approval"');
  expect(text(markup)).toContain("engineering ✓");
  expect(button(markup, "Approved")).toBeDefined();
});

test("writing, failed with retry, waiting and finished steps", () => {
  const writing = step(writingStep());
  expect(text(writing)).toContain("AI is writing version 3.");
  expect(text(writing)).toMatch(
    /Running for \d+ (min \d+ )?s\. Runner runner-b took it\./,
  );
  expect(text(writing)).toContain("Trying again: attempt 2 of 3.");
  expect(button(writing, "Approve")).toBeUndefined();
  expect(text(writing)).toContain(
    "The rule is met with a revision request: AI is writing version 3.",
  );
  expect(writing).not.toContain("＋ Comment");
  const failed = step(failedStep());
  expect(text(failed)).toContain("The round failed");
  expect(text(failed)).toContain("fields.json: the field problem has no value");
  expect(button(failed, "Ask AI again")).toBeDefined();
  expect(text(step(waitingStep()))).toContain(
    "This step waits for the previous one to finish.",
  );
  const finished = step(finishedStep());
  expect(text(finished)).toContain("Finished with version 1.");
  expect(text(finished)).toContain("Approved by ana");
  expect(button(finished, "Approve")).toBeUndefined();
  expect(finished).not.toContain("<textarea");
  expect(text(finished)).toContain("Installments by Pix");
  expect(text(finished)).not.toContain("Not filled.");
  expect(text(finished)).toContain("Clear enough to shape.");
});

test("text typed on a version that is gone is shown, not sent", () => {
  const t = text(
    step(openStep(), {}, [
      { label: "Which partner did you talk to?", text: "My long answer" },
    ]),
  );
  expect(t).toContain("A newer version arrived");
  expect(t).toContain("My long answer");
});

test("an earlier version shows everyone's inputs, its comments, reactions and files", () => {
  const data = openStep();
  const version = versionPage(data, 1, knownComponents, "ana");
  if (version === null) throw new Error("fixture");
  const t = text(html(<VersionView step={data} version={version} go={noop} />));
  expect(t).toContain("Version 1");
  expect(t).toContain("None yet");
  expect(t).toContain("Ask finance");
  expect(t).toContain("Only above 600.");
  expect(t).toContain("Requested a revision");
  expect(t).toContain("idea.md (120 B)");
});

test("historical version displays its own generation selection, including empty and unknown", () => {
  const data = openStep();
  const previous = data.history[0];
  if (!previous) throw new Error("fixture");
  for (const [files, expected] of [
    [[{ id: "old", name: "old-reference.txt" }], "old-reference.txt"],
    [[], "No files selected for this version."],
    [null, "Selection unknown for this version."],
  ] as const) {
    const historical = {
      ...data,
      history: [{ ...previous, generationFiles: files }],
    };
    const version = versionPage(
      historical,
      previous.number,
      knownComponents,
      "ana",
    );
    if (!version) throw new Error("fixture");
    expect(
      text(html(<VersionView step={historical} version={version} go={noop} />)),
    ).toContain(expected);
  }
});

test("a version a round wrote says which model and thinking ran, and on the fallback, why; a form version says nothing (specs/018-workspace-models)", () => {
  const shown = text(step(openStep()));
  expect(shown).toContain(
    "Written by opencode-go/claude-haiku-5-5 · thinking low · on the fallback model: usage limit",
  );
  expect(shown).toContain(
    "Written by openrouter/anthropic/claude-haiku-5.5 · thinking low",
  );
  const data = openStep();
  const version = versionPage(data, 1, knownComponents, "ana");
  if (version === null) throw new Error("fixture");
  const earlier = text(
    html(<VersionView step={data} version={version} go={noop} />),
  );
  expect(earlier).toContain(
    "Written by openrouter/anthropic/claude-haiku-5.5 · thinking low",
  );
  expect(earlier).not.toContain("fallback");
  expect(text(step(finishedStep()))).not.toContain("Written by");
  expect(text(step(formStep(null)))).not.toContain("Written by");
});

const listOf = (
  artifacts: readonly (typeof ideaArtifact)[],
  more: Partial<ListState> = {},
): ListState => ({
  ...listStart(allActive),
  rows: artifacts.map((a) => asSummary(a, "2026-12-11T09:00:00.000Z")),
  pages: 1,
  ...more,
});

const listView = (list: ListState, extra: { busy?: boolean } = {}) =>
  html(
    <ArtifactsView
      list={list}
      flows={flows}
      busy={extra.busy ?? false}
      error={null}
      onStart={noop}
      onFilters={noop}
      onMore={noop}
      onRefresh={noop}
      onUnarchive={noop}
      go={noop}
    />,
  );

test("the artifacts list, starting a flow, and the flows Studio refused", () => {
  const page = listView(listOf([ideaArtifact, finishedIdeaArtifact]));
  const t = text(page);
  expect(t).toContain("Idea · 3f2a1c9e");
  expect(t).toContain("Idea: Shape the idea · Open");
  expect(t).toContain("Idea: finished");
  expect(t).toContain("changed 2026-12-11 09:00 UTC");
  expect(t).toContain("Start a flow on a new artifact");
  expect(page).toContain('value="idea"');
  expect(t).toContain("Change starts only on an artifact where Idea finished");
  expect(t).toContain("broken.yaml : steps: required");
  expect(t).not.toContain("Load more");
});

test("the list and the artifact show the artifact's tags, and nothing without them (specs/109-artifact-tags)", () => {
  const tagged = { ...ideaArtifact, tags: ["hotfix", "team:payments"] };
  const row = listView(listOf([tagged, finishedIdeaArtifact]));
  expect(row).toMatch(
    /<p class="app-tags"><span class="cz-tag cz-tag--blue">hotfix<\/span><span class="cz-tag cz-tag--blue">team:payments<\/span><\/p>/,
  );
  expect(row.match(/cz-tag--blue/g)).toHaveLength(2);
  const view = (artifact: typeof ideaArtifact) =>
    html(
      <ArtifactView
        artifact={artifact}
        flows={flows}
        busy={false}
        error={null}
        onStart={noop}
        go={noop}
      />,
    );
  expect(text(view(tagged))).toContain("Tags: hotfix team:payments");
  expect(text(view(ideaArtifact))).not.toContain("Tags:");
  expect(view(ideaArtifact)).not.toContain("cz-tag--blue");
});

test("the list's filters: archive state, flow, its steps, changed since and needs me", () => {
  const page = listView(
    listOf([ideaArtifact], {
      filters: {
        archive: "all",
        flow: "idea",
        step: "describe",
        needsMe: true,
        stopped: false,
        changed: "7d",
      },
    }),
  );
  expect(page).toMatch(/<input[^>]*checked=""[^>]*value="all"/);
  expect(page).toMatch(/<option value="idea" selected="">Idea<\/option>/);
  expect(page).toMatch(
    /<option value="describe" selected="">Describe the idea<\/option>/,
  );
  expect(page).toMatch(/<option value="7d" selected="">Last 7 days<\/option>/);
  expect(page).toMatch(/<input type="checkbox" checked=""/);
  expect(text(page)).toContain("All artifacts, archived too");
  const none = listView(listOf([]));
  expect(none).toMatch(/<select[^>]*disabled=""[^>]*>.*Choose a flow first/);
  expect(text(none)).toContain("No artifact yet.");
  expect(
    text(listView(listOf([], { filters: { ...allActive, needsMe: true } }))),
  ).toContain("No artifact matches these filters.");
});

test("a list with more pages offers Load more, a changed list offers Refresh, and a refused read keeps the rows", () => {
  const empty = text(listView(listOf([], { cursor: "next" })));
  expect(empty).toContain(
    "Nothing matched yet; Studio has more to look through.",
  );
  expect(empty).toContain("Load more");
  const changed = text(
    listView(
      listOf([ideaArtifact], {
        pages: 2,
        changed: true,
        refusal: {
          kind: "api-refusal",
          status: 0,
          code: "unreachable",
          message: "Studio does not answer",
          problems: [],
        },
      }),
    ),
  );
  expect(changed).toContain("The list changed since you read it. Refresh");
  expect(changed).toContain("The list could not be read");
  expect(changed).toContain("Idea · 3f2a1c9e");
  expect(text(listView(listStart(allActive)))).toContain("Loading…");
});

test("an artifact offers only the flows that can start there, and says why the others cannot", () => {
  const view = (artifact: typeof ideaArtifact) =>
    html(
      <ArtifactView
        artifact={artifact}
        flows={flows}
        busy={false}
        error={null}
        onStart={noop}
        go={noop}
      />,
    );
  const done = view(finishedIdeaArtifact);
  expect(done).toContain('value="change"');
  expect(done).not.toContain('value="idea"');
  expect(text(done)).toContain("Finished here: Idea ✓");
  expect(text(done)).toContain(
    "Idea : Already ran on this artifact; a flow runs once on an artifact.",
  );
  const other = view(otherArtifact);
  expect(other).toContain('value="idea"');
  expect(other).not.toContain('value="change"');
  expect(text(other)).toContain(
    "Change : Idea must finish on this artifact first.",
  );
  const going = view(ideaArtifact);
  expect(going).not.toContain('type="radio"');
  expect(text(going)).toContain("A flow run is going on this artifact");
});

test("the sign-in form shows its refusal", () => {
  const markup = html(
    <SignInView
      notice="Your session ended. Sign in again."
      error="The username or password is wrong."
      busy={false}
      onSubmit={noop}
    />,
  );
  const t = text(markup);
  expect(markup).toContain("<svg");
  expect(markup).toContain('viewBox="38 42 124 124"');
  expect(t).toContain("Quatilo");
  expect(t).toContain("Sign in");
  expect(t).toContain("Your session ended. Sign in again.");
  expect(t).toContain("The username or password is wrong.");
});

test("while a reaction is on its way, inputs take no typing and the buttons wait", () => {
  const markup = step(
    openStep({ which: "Two", anaReacted: false }),
    {},
    [],
    true,
  );
  expect(markup).not.toContain('value="Two"');
  expect(markup).not.toContain("<textarea");
  expect(text(markup)).toContain("Two");
  expect(button(markup, "Send for review")).toContain("disabled");
});

test("an input of a component the app does not know keeps its note in the history and in a finished step", () => {
  const budget = {
    name: "budget",
    component: "money",
    props: { label: "Budget" },
    readOnly: false,
    required: false,
  };
  const done = finishedStep();
  const finished: Step = {
    ...done,
    content: done.content && {
      ...done.content,
      fields: [...(done.content.fields ?? []), budget],
      approvals: done.content.approvals.map((a) => ({
        ...a,
        snapshot: { idea: "Installments by Pix", budget: { amount: 10 } },
      })),
    },
  };
  const t = text(step(finished));
  expect(t).toContain("This app does not show the component money");
  expect(t).toContain("&quot;amount&quot;: 10");
  const open = openStep();
  const withHistory: Step = {
    ...open,
    history: open.history.map((h) => ({
      ...h,
      fields: [...h.fields, budget],
      inputs: [
        ...h.inputs,
        { person: "bea", field: "budget", value: { amount: 7 } },
      ],
    })),
  };
  const version = versionPage(withHistory, 1, knownComponents, "ana");
  if (version === null) throw new Error("fixture");
  const v = text(
    html(<VersionView step={withHistory} version={version} go={noop} />),
  );
  expect(v).toContain("This app does not show the component money");
  expect(v).toContain("&quot;amount&quot;: 7");
});

const executionRun = (
  id: string,
  state: "going" | "finished" | "cancelled" | "stopped",
  restart: NonNullable<typeof ideaArtifact.executionRuns>[number]["restart"],
) => ({
  id,
  execution: { id: "implement", name: "Implement", version: 1 },
  state,
  kind: state === "cancelled" ? "limit" : null,
  startedAt: "2026-12-10T10:00:00Z",
  endedAt: state === "going" ? null : "2026-12-10T11:00:00Z",
  restart,
});

const firstRun = "aaaaaaaa-0000-4000-8000-000000000001";
const secondRun = "bbbbbbbb-0000-4000-8000-000000000002";
const activity = (
  position: number,
  type: string,
  fields: Readonly<Record<string, Json>>,
) => ({
  position: String(position),
  type,
  time: "2026-12-10T10:00:00Z",
  artifact: finishedIdeaArtifact.id,
  ...fields,
});
const rerunActivity = [
  activity(1, "execution-run.started", {
    executionRun: firstRun,
    execution: { name: "Implement" },
  }),
  activity(2, "execution-run.cancelled", {
    executionRun: firstRun,
    kind: "limit",
    reason: "the limit",
    need: null,
  }),
  activity(3, "execution-run.restart-requested", {
    executionRun: firstRun,
    execution: "implement",
    mode: "from-scratch",
    person: "ana",
    note: "a private note for the session",
  }),
  activity(4, "execution-run.started", {
    executionRun: secondRun,
    execution: { name: "Implement" },
  }),
];

test("Run again sits on its own panel: the warning before from scratch, the reason when the caller may not, nothing while the latest run goes", () => {
  const ask = async () => null;
  const option = (
    restart: NonNullable<typeof ideaArtifact.executionRuns>[number]["restart"],
    state: "going" | "cancelled" = "cancelled",
  ) =>
    latestRerun({
      ...finishedIdeaArtifact,
      executionRuns: [executionRun(firstRun, state, restart)],
    });
  const closed = text(
    html(
      <RerunPanel
        option={option({ canRestart: true })}
        events={rerunActivity.slice(0, 2)}
        onRestart={ask}
      />,
    ),
  );
  expect(closed).toContain("Implement · aaaaaaaa");
  expect(closed).toContain("Cancelled · limit");
  expect(closed).toContain("Run again");
  expect(closed).not.toContain("Running from scratch");
  expect(closed).not.toMatch(/Rodar|do zero|continuar/);
  const open = text(
    html(
      <RerunPanel
        option={option({ canRestart: true })}
        events={rerunActivity.slice(0, 2)}
        onRestart={ask}
        initial={{ ...rerunClosed, open: true }}
      />,
    ),
  );
  expect(open).toContain(
    "Running from scratch rebuilds the branch and replaces the code of the open pull request.",
  );
  expect(open).toContain("Run again from scratch");
  expect(open).toContain("Cancel");
  const refused = text(
    html(
      <RerunPanel
        option={option({ canRestart: true })}
        events={rerunActivity.slice(0, 2)}
        onRestart={ask}
        initial={{ ...rerunClosed, open: true, error: "Not allowed now." }}
      />,
    ),
  );
  expect(refused).toContain("Not allowed now.");
  expect(refused).not.toContain("Run again requested");
  expect(refused).not.toContain("Waiting for the new run to start");
  const byRole = text(
    html(
      <RerunPanel
        option={option({
          canRestart: false,
          reason: {
            code: "role-required",
            message: "ana holds none of the roles: engineering",
          },
        })}
        events={null}
        onRestart={ask}
      />,
    ),
  );
  expect(byRole).toContain("ana holds none of the roles: engineering");
  expect(byRole).not.toContain("Run again from scratch");
  expect(
    html(
      <RerunPanel
        option={option(
          {
            canRestart: false,
            reason: { code: "execution-run-going", message: "running" },
          },
          "going",
        )}
        events={null}
        onRestart={ask}
      />,
    ),
  ).not.toContain("Run again");
});

test("after Run again is accepted the panel waits for the new run, and confirms only once it started", () => {
  const option = latestRerun({
    ...finishedIdeaArtifact,
    executionRuns: [executionRun(firstRun, "cancelled", { canRestart: true })],
  });
  const asked = { ...rerunClosed, asked: { run: firstRun, since: "2" } };
  const panel = (events: typeof rerunActivity) =>
    text(
      html(
        <RerunPanel
          option={option}
          events={events}
          onRestart={async () => null}
          initial={asked}
        />,
      ),
    );
  expect(panel(rerunActivity.slice(0, 2))).toContain(
    "Waiting for the new run to start",
  );
  expect(panel(rerunActivity.slice(0, 3))).toContain(
    "Waiting for the new run to start",
  );
  expect(panel(rerunActivity)).toContain("Run again requested");
  expect(panel(rerunActivity)).not.toContain("Waiting for the new run");
});

test("the execution page: the latest run open with Run again beside it, earlier runs closed with why each ended, and the merge state", () => {
  const markup = html(
    <ArtifactEventsView
      state={{ position: "4", events: rerunActivity }}
      status=""
      beside={<p>BESIDE-LATEST</p>}
    />,
  );
  const [latest = "", earlier = ""] = markup.split('class="app-runs-earlier"');
  expect(text(latest)).toContain("Implement · bbbbbbbb");
  expect(text(latest)).toContain("Run again by ana");
  expect(latest).toContain("BESIDE-LATEST");
  expect(latest).not.toContain("<details");
  expect(text(earlier)).toContain("Earlier runs");
  expect(earlier).toMatch(/<details class="app-run-earlier">/);
  expect(earlier).not.toMatch(/<details[^>]* open/);
  expect(text(earlier)).toContain(
    "Implement · aaaaaaaa · Cancelled by the limit",
  );
  expect(earlier).not.toContain("BESIDE-LATEST");
  expect(markup).not.toContain("a private note for the session");
  expect(text(latest)).toContain("After approval No pull request yet");
  expect(text(earlier)).toContain("After approval Not merged");
});

test("After approval follows the pull request: waiting on GitHub, then merged with its link", () => {
  const pr = (position: number, type: string) =>
    activity(position, type, {
      executionRun: secondRun,
      service: "github",
      repository: "quatilo",
      number: 7,
      url: "https://github.com/acme/quatilo/pull/7",
    });
  const waiting = [...rerunActivity, pr(5, "pull-request.branch-updated")];
  const view = (events: typeof rerunActivity) =>
    html(
      <ArtifactEventsView
        state={{ position: events.at(-1)?.position ?? "0", events }}
        status=""
      />,
    );
  expect(text(view(waiting))).toContain(
    "After approval Waiting for approval on GitHub",
  );
  const merged = view([...waiting, pr(6, "pull-request.merged")]);
  expect(text(merged)).toContain("After approval Merged");
  expect(merged).toContain('href="https://github.com/acme/quatilo/pull/7"');
});

test("the stage pills carry text, a label with their state, and mark only the current stage", () => {
  const markup = html(
    <ChangeNav
      id={finishedIdeaArtifact.id}
      active="execution"
      go={noop}
      path={["Plan", "Execution", "Reviews", "PR"]}
      progress={[
        { label: "Plan", state: "done" },
        { label: "Execution", state: "current" },
        { label: "Reviews", state: "waiting" },
      ]}
    />,
  );
  expect(markup).toContain('aria-label="Plan: done"');
  expect(markup).toContain('aria-label="Execution: current stage"');
  expect(markup).toContain('aria-label="Reviews: not reached yet"');
  expect(markup.match(/aria-current="step"/g)).toHaveLength(1);
  expect(markup).toMatch(/app-pill--blue"[^>]*aria-current="step"/);
  expect(markup).toContain("app-pill--green");
  expect(text(markup)).toContain("✓ Plan");
});

test("the artifact header offers Rename; while renaming it shows the title with Save and Cancel, and a refusal keeps the text", () => {
  const view = html(
    <ArtifactView
      artifact={finishedIdeaArtifact}
      flows={flows}
      busy={false}
      error={null}
      onStart={noop}
      onRename={async () => null}
      go={noop}
    />,
  );
  expect(button(view, "Rename")).toBeDefined();
  expect(
    button(
      html(
        <ArtifactView
          artifact={finishedIdeaArtifact}
          flows={flows}
          busy={false}
          error={null}
          onStart={noop}
          go={noop}
        />,
      ),
      "Rename",
    ),
  ).toBeUndefined();
  const editing = html(
    <RenameTitle
      title="Old title"
      onRename={async () => null}
      initial={{
        editing: true,
        draft: "New title",
        sending: false,
        error: "The title is too long.",
      }}
    />,
  );
  expect(editing).toContain('value="New title"');
  expect(button(editing, "Save")).toBeDefined();
  expect(button(editing, "Cancel")).toBeDefined();
  expect(text(editing)).toContain("The title is too long.");
  expect(editing).toContain('aria-invalid="true"');
});

test("renaming through the fake API shows the new title in the list and the header", async () => {
  const api = createFakeStudioApi();
  const session = await api.signIn("ana", password);
  if (isApiRefusal(session)) throw new Error("sign-in refused");
  const started = await api.startFlowRun(session.token, "form", null);
  if (isApiRefusal(started)) throw new Error("start refused");
  const target = { id: started.artifact };
  expect(
    await api.renameArtifact(session.token, target.id, "New title"),
  ).toBeNull();
  const after = await api.artifacts(session.token);
  if (isApiRefusal(after)) throw new Error("list refused");
  const renamed = after.find((a) => a.id === target.id);
  if (renamed === undefined) throw new Error("artifact gone");
  const page = await api.artifactList(session.token, {});
  if (isApiRefusal(page)) throw new Error("list refused");
  expect(
    text(
      listView({
        ...listStart(allActive),
        rows: page.artifacts,
        pages: 1,
      }),
    ),
  ).toContain("New title");
  expect(
    text(
      html(
        <ArtifactView
          artifact={renamed}
          flows={flows}
          busy={false}
          error={null}
          onStart={noop}
          go={noop}
        />,
      ),
    ),
  ).toContain("New title");
});

test("read-only text fields render Markdown as elements, never as raw HTML, with safe links only", () => {
  const original = openStep({ anaReacted: false });
  const value =
    "- a\n  - b\n\n**strong** *italic* `code` [site](https://example.com) [bad](javascript:alert(1)) <b>raw</b>";
  const markup = step({
    ...original,
    current: original.current && {
      ...original.current,
      fields: original.current.fields.map((f) =>
        f.name === "problem" ? { ...f, value } : f,
      ),
    },
  });
  expect(markup).toMatch(
    /<ul class="app-md__list"><li><p>a<\/p><ul class="app-md__list"><li><p>b<\/p><\/li><\/ul><\/li><\/ul>/,
  );
  expect(markup).toContain("<strong>strong</strong>");
  expect(markup).toContain("<em>italic</em>");
  expect(markup).toContain('<code class="app-md__code">code</code>');
  expect(markup).toContain(
    '<a class="app-md__link" href="https://example.com/" target="_blank" rel="noopener noreferrer">site</a>',
  );
  expect(markup).not.toContain("javascript:");
  expect(markup).not.toContain("<b>raw</b>");
  expect(markup).toContain("&lt;b&gt;raw&lt;/b&gt;");
});

test("each field has its own panel, in field order, with none inside another", () => {
  const original = openStep({ which: "Two" });
  const markup = step(original);
  const panels = [
    ...markup.matchAll(
      /<section class="cz-docblock cz-card app-field-panel" aria-labelledby="([^"]+)"/g,
    ),
  ].map((m) => m[1]);
  const page = stepPage(original, run, "ana", knownComponents, {});
  expect(panels).toHaveLength(page.fields.length);
  expect(panels).toEqual(page.fields.map((f) => `field-${f.name}`));
  const stack: boolean[] = [];
  let nested = false;
  for (const tag of markup.matchAll(/<section[^>]*>|<\/section>/g)) {
    if (tag[0] === "</section>") stack.pop();
    else {
      const panel =
        tag[0].includes("app-field-panel") || tag[0].includes("cz-card");
      if (panel && stack.includes(true)) nested = true;
      stack.push(panel);
    }
  }
  expect(nested).toBe(false);
  const withoutFields = step({
    ...original,
    current: original.current && { ...original.current, fields: [] },
  });
  expect(withoutFields).not.toContain("app-field-panel");
});

test("Approve: hidden with the reason for a caller without the step's role, hidden after their own approval, shown otherwise", () => {
  const original = openStep({ anaReacted: false });
  const readOnlyStep = readOnlyOpenStep;
  const noRole = step(readOnlyStep({ ...original, callerRoles: [] }));
  expect(text(noRole)).toContain(
    "You cannot approve this step: it needs one of the roles product, engineering.",
  );
  expect(button(noRole, "Approve")).toBeUndefined();
  const approved = step(
    readOnlyStep({ ...openStep(), callerRoles: ["product"] }),
  );
  expect(text(approved)).toContain("You approved version 2");
  expect(button(approved, "Approved")).toBeUndefined();
  const allowed = step(readOnlyStep({ ...original, callerRoles: ["product"] }));
  expect(button(allowed, "Approve")).toBeDefined();
  expect(text(allowed)).not.toContain("You cannot approve");
  const unknown = step(readOnlyStep(original));
  expect(button(unknown, "Approve")).toBeDefined();
});

test("the active list ends with a quiet way to the archived ones, whose rows offer Unarchive (specs/037-artifact-archive)", () => {
  const list = text(listView(listOf([ideaArtifact])));
  expect(list.trim().endsWith("Archived artifacts")).toBe(true);
  const archived = {
    ...finishedIdeaArtifact,
    archived: true,
    archivedAt: "2026-12-10T12:30:00.000Z",
    archivedBy: "bea",
  };
  const view = text(
    listView(
      listOf([archived], { filters: { ...allActive, archive: "archived" } }),
    ),
  );
  expect(view).toContain("Archived artifacts");
  expect(view).toContain("Archived by bea · 2026-12-10 12:30 UTC");
  expect(view).toContain("Unarchive");
  expect(view).not.toContain("Start a flow on a new artifact");
  expect(
    text(
      listView(listOf([], { filters: { ...allActive, archive: "archived" } })),
    ),
  ).toContain("No artifact matches these filters.");
});

test("an artifact waiting for a person offers Archive; an archived one shows Unarchive", () => {
  const view = (artifact: typeof ideaArtifact) =>
    html(
      <ArtifactView
        artifact={artifact}
        flows={flows}
        busy={false}
        error={null}
        onStart={noop}
        onArchive={async () => null}
        go={noop}
      />,
    );
  const done = view(finishedIdeaArtifact);
  expect(done).toMatch(/<button[^>]*>Archive<\/button>/);
  expect(done).not.toMatch(/<button[^>]*disabled[^>]*>Archive<\/button>/);
  const going = view(ideaArtifact);
  expect(going).not.toMatch(/<button[^>]*disabled[^>]*>Archive<\/button>/);
  const archived = view({
    ...finishedIdeaArtifact,
    archived: true,
    archivedAt: "2026-12-10T12:30:00.000Z",
    archivedBy: "bea",
  });
  expect(text(archived)).toContain(
    "Archived. Archived by bea on 2026-12-10 12:30 UTC.",
  );
  expect(archived).toMatch(/<button[^>]*>Unarchive<\/button>/);
  expect(text(archived)).toContain(
    "This artifact is archived; choose Unarchive to start a flow on it.",
  );
});

test("the Archive action archives through the API and says why Studio refused (specs/037-artifact-archive)", async () => {
  const api = createFakeStudioApi();
  const signed = await api.signIn("ana", password);
  if (isApiRefusal(signed)) throw new Error(signed.message);
  const started = await api.startFlowRun(signed.token, "form", null);
  if (isApiRefusal(started)) throw new Error(started.message);
  let reloads = 0;
  const act = archiveWith(api, signed.token, started.artifact, () => {
    reloads += 1;
  });
  expect(await act(true)).toBeNull();
  expect(await act(true)).toBe("This artifact is already archived.");
  expect(reloads).toBe(2);
  const listed = await api.artifacts(signed.token);
  if (isApiRefusal(listed)) throw new Error(listed.message);
  expect(listed.map((a) => a.id)).not.toContain(started.artifact);
});

test("a version's files are download buttons when the screen offers downloads, and text otherwise", () => {
  const files = [
    { path: "fields.json", size: 812 },
    { path: "mockups/home.html", size: 4300 },
  ];
  const offered = html(<VersionFiles files={files} onDownload={noop} />);
  expect(offered).toMatch(/<button[^>]*>mockups\/home.html<\/button>/);
  expect(text(offered)).toContain("fields.json (812 B)");
  expect(text(offered)).toContain("mockups/home.html (4.2 KB)");
  expect(html(<VersionFiles files={files} />)).not.toContain("<button");
  expect(html(<VersionFiles files={[]} />)).not.toContain(
    "Files of this version",
  );
});

/** A step of the reopened artifact (specs/110-reopen-step), in the run it belongs to. */
function reopenStepView(data: Step, form: ReopenForm = reopenClosed) {
  const owner =
    reopenedArtifact.flowRuns.find((r) => r.id === data.flowRun) ?? null;
  return html(
    <StepView
      step={data}
      run={owner}
      page={stepPage(data, owner, "bea", knownComponents, {})}
      drafts={{}}
      dropped={[]}
      error={null}
      busy={false}
      on={on}
      reopenForm={form}
    />,
  );
}

test("a finished step of the newest run offers Reopen, whose form asks why and explains what it does (specs/110-reopen-step)", () => {
  const closed = reopenStepView(reopenableStep());
  expect(button(closed, "Reopen this step")).toBeDefined();
  expect(closed).toContain('aria-label="Reopen this step"');
  expect(text(closed)).not.toContain("Why reopen it?");
  const opened = reopenStepView(reopenableStep(), reopenOpened(reopenClosed));
  expect(text(opened)).toContain("Why reopen it?");
  expect(text(opened)).toContain(reopenExplanation);
  expect(text(opened)).toContain(
    "This step and every step after it lose their approval and run again; people approve them again under the same rule.",
  );
  expect(opened).toMatch(/<textarea[^>]*required=""/);
  expect(button(opened, "Reopen")).toBeDefined();
  expect(button(opened, "Cancel")).toBeDefined();
  expect(button(opened, "Reopen this step")).toBeUndefined();
  const refused = reopenStepView(reopenableStep(), {
    ...reopenTyped(reopenOpened(reopenClosed), "  "),
    error: "Write why you reopen this step.",
  });
  expect(refused).toMatch(/role="alert"[^>]*>Write why you reopen this step\./);
  const sending = reopenStepView(reopenableStep(), {
    ...reopenTyped(reopenOpened(reopenClosed), "The partner changed."),
    sending: true,
  });
  expect(sending).toMatch(/<fieldset[^>]*disabled=""/);
  expect(button(sending, "Reopening…")).toBeDefined();
  expect(sending).toContain("The partner changed.");
});

test("a step that cannot be reopened says why where the action would be, and a step without `reopen` says nothing (specs/110-reopen-step)", () => {
  for (const [code, note] of [
    [
      "artifact-frozen",
      "A pull request of this artifact merged, so the artifact is frozen; a further change is a new artifact.",
    ],
    ["execution-run-going", "An execution holds this artifact"],
    [
      "role-required",
      "You hold none of the roles this flow lets reopen a step.",
    ],
  ] as const) {
    const markup = reopenStepView(reopenableStep(reopenRefusals[code]));
    expect(button(markup, "Reopen this step")).toBeUndefined();
    expect(markup).toMatch(/class="app-reopen__note" role="note"/);
    expect(text(markup)).toContain(note);
  }
  const plain = step(finishedStep());
  expect(plain).not.toContain("Reopen this step");
  expect(plain).not.toContain("app-reopen");
  expect(stepReopenOffer(finishedStep())).toEqual({ kind: "none" });
});

test("the step page of a superseded run says so and links to the step in the newer run (specs/110-reopen-step)", () => {
  const markup = reopenStepView(supersededStep());
  expect(text(markup)).toContain(
    "This flow run was superseded by a reopening; it no longer changes.",
  );
  expect(button(markup, "Open this step in the newer run")).toBeDefined();
  expect(button(markup, "Reopen this step")).toBeUndefined();
  expect(markup).not.toContain("app-reopen__note");
  expect(text(reopenStepView(reopenableStep()))).not.toContain("superseded");
});

test("the artifact shows a superseded run with a link to its successor, and the reopened run's step, person and reason (specs/110-reopen-step)", () => {
  const markup = html(
    <ArtifactView
      artifact={reopenedArtifact}
      flows={flows}
      busy={false}
      error={null}
      onStart={noop}
      go={noop}
    />,
  );
  expect(markup).toContain(
    '<span class="cz-tag cz-tag--neutral">Superseded</span>',
  );
  expect(markup).toContain('<span class="cz-tag cz-tag--purple">Going</span>');
  expect(text(markup)).toContain(
    "Superseded by a reopening; it no longer changes. Open flow run 2",
  );
  expect(button(markup, "Open flow run 2")).toBeDefined();
  expect(text(markup)).toContain(
    "Reopened from Shape the idea by bea on 2026-12-09 10:00 UTC:",
  );
  expect(markup).toContain(
    `<p class="app-reopened__reason">${reopenReason}</p>`,
  );
  const hostile = html(
    <ArtifactView
      artifact={{
        ...reopenedArtifact,
        flowRuns: reopenedArtifact.flowRuns.map((r) =>
          r.reopened
            ? { ...r, reopened: { ...r.reopened, reason: "<b>bold</b>" } }
            : r,
        ),
      }}
      flows={flows}
      busy={false}
      error={null}
      onStart={noop}
      go={noop}
    />,
  );
  expect(hostile).toContain("&lt;b&gt;bold&lt;/b&gt;");
  expect(hostile).not.toContain("<b>bold</b>");
});

test("the activity reads a reopening, the approvals lost, the closed pull request and the new approval (specs/110-reopen-step)", () => {
  const markup = html(
    <ArtifactEventsView
      state={{ position: "44", events: reopenEvents }}
      status=""
    />,
  );
  const t = text(markup);
  expect(t).toContain("bea: reopened version 2 of shape");
  expect(t).toContain(
    "shape: version 2 lost its approval (approved by ana, bea)",
  );
  expect(t).toContain("api: PR #12 closed after a reopening · branch deleted");
  expect(t).toContain("ana: shape: version 3 approved");
  expect(t).not.toContain(reopenReason);
});

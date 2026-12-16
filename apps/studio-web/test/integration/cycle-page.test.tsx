// The cycle's screens rendered to HTML from recorded answers
// (specs/014-app-cycle-view, T008 to T015). No browser: react-dom/server
// renders the views, and the shell inside the app's context.
import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ReactElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { UiRoot } from "../../src/adapters/page/App.tsx";
import { knownComponents } from "../../src/adapters/page/fields.tsx";
import type { HomeData } from "../../src/adapters/page/list.ts";
import { listStart } from "../../src/adapters/page/list.ts";
import { JourneyView } from "../../src/adapters/page/screens/Artifact.tsx";
import { ArtifactsView } from "../../src/adapters/page/screens/Artifacts.tsx";
import {
  BoardView,
  MissingView,
  SectionView,
} from "../../src/adapters/page/screens/Board.tsx";
import {
  HomeFilters,
  HomeView,
  StoppedView,
} from "../../src/adapters/page/screens/Home.tsx";
import { HowItWorksView } from "../../src/adapters/page/screens/HowItWorks.tsx";
import { LaunchDetails } from "../../src/adapters/page/screens/Launch.tsx";
import {
  type StepHandlers,
  StepView,
} from "../../src/adapters/page/screens/Step.tsx";
import { Shell } from "../../src/adapters/page/shell.tsx";
import { type Cycle, StudioContext } from "../../src/adapters/page/studio.tsx";
import type {
  Artifact,
  ArtifactSummary,
  Flows,
  LaunchView,
} from "../../src/domain/api.ts";
import {
  allActive,
  summaryName,
  waitingReads,
} from "../../src/domain/artifact-list.ts";
import { artifactName } from "../../src/domain/artifacts.ts";
import { journey, meter } from "../../src/domain/cycle.ts";
import {
  isNavigation,
  type Navigation,
  type Resolved,
  readNavigation,
  resolveNavigation,
} from "../../src/domain/navigation.ts";
import type { Route } from "../../src/domain/route.ts";
import { stepPage } from "../../src/domain/step-page.ts";
import {
  closed,
  cycleArtifacts,
  cycleFlows,
  cycleNavigationSource,
  deciding,
  decisionStep,
  fixing,
  framed,
  reopenedBet,
  specifying,
  specStep,
} from "../../src/testing/cycle-fixtures.ts";
import { flows as exampleFlows } from "../../src/testing/fixtures.ts";
import { createFakeStudioApi } from "../../src/testing/studio-api.fake.ts";
import { asSummary } from "../../src/testing/summaries.ts";

const html = (element: ReactElement) =>
  renderToStaticMarkup(<UiRoot>{element}</UiRoot>);
const text = (markup: string) =>
  markup
    .replace(/<[^>]+>/g, " ")
    .replaceAll("&#x27;", "'")
    .replaceAll("&quot;", '"')
    .replaceAll("&amp;", "&")
    .replace(/\s+/g, " ");
const noop = () => {};

test("the launch keeps its hold visible but only offers a decision to an eligible caller", () => {
  const launch: LaunchView = {
    launch: "launch-1",
    stage: "held",
    area: "Checkout",
    service: "API",
    environment: "Test",
    reason: "Missing metrics",
    exposedAt: null,
    nextCheckAt: "2026-12-15T05:00:00.000Z",
    windowEnd: null,
    pending: {
      id: "request-1",
      reason: "Missing metrics",
      actions: ["disable"],
    },
    canDecide: true,
    decisionPending: false,
    decisionRejection: null,
    readings: [],
    effects: [{ effect: "configure", outcome: "confirmed" }],
  };
  const view = (view: LaunchView) =>
    text(html(<LaunchDetails launch={view} onDecide={async () => null} />));
  expect(view(launch)).toContain("Disable launch");
  const waiting = view({ ...launch, canDecide: false, decisionPending: true });
  expect(waiting).toContain("Missing metrics");
  expect(waiting).toContain("Waiting for the Orchestrator.");
  expect(waiting).toContain("Configure experiment: confirmed");
  expect(waiting).not.toContain("Disable launch");
  const ready = view({
    ...launch,
    stage: "awaiting-comparison",
    pending: {
      id: "comparison",
      reason: "Review the comparison.",
      actions: ["promote", "disable"],
    },
    comparison: {
      status: "ready",
      experiment: "checkout",
      metric: "orders",
      windowStart: "2026-12-14T05:00:00.000Z",
      windowEnd: "2026-12-15T05:00:00.000Z",
      observedAt: "2026-12-15T05:00:00.000Z",
      criteria: "Compare orders.",
      groups: [
        { variant: "a", value: 0, sampleCount: 100 },
        { variant: "b", value: 3, sampleCount: 101 },
      ],
      difference: 3,
    },
  });
  expect(ready).toContain(
    "Control · a Treatment · b Value 0 3 Samples 100 101",
  );
  expect(ready).toContain("Treatment − control: 3");
  expect(ready).toContain("Compare orders.");
  expect(ready).toContain("Decision note (required to promote)");
  expect(ready).toContain("Promote treatment to 100%");
  expect(view({ ...launch, stage: "promoted", pending: null })).toContain(
    "The deployed service version was not reverted.",
  );
});

const navigation = ((): Navigation => {
  const read = readNavigation(cycleNavigationSource);
  if (!isNavigation(read)) throw new Error(read.problems.join("; "));
  return read;
})();
const upstream = navigation.stages[1];
if (upstream === undefined) throw new Error("no upstream stage");

test("the shipped navigation file matches the cycle's flows and falls back on today's example flows", () => {
  const shipped = readFileSync(
    resolve(import.meta.dir, "../../src/adapters/page/navigation.json"),
    "utf8",
  );
  const cycle = resolveNavigation(shipped, cycleFlows);
  expect(cycle.mode).toBe("cycle");
  const example = resolveNavigation(shipped, exampleFlows);
  expect(example.mode).toBe("generic");
  if (example.mode === "generic")
    expect(example.problems).toContain(
      'the workspace has no valid flow "bet" (Studio refused broken.yaml)',
    );
});

function inShell(
  resolved: Resolved | null,
  active = "home",
  flows: Flows = cycleFlows,
) {
  const cycle: Cycle = {
    flows: resolved === null ? null : flows,
    artifacts: cycleArtifacts,
    refusal: null,
    resolved,
    title: artifactName,
    reload: noop,
  };
  return html(
    <StudioContext.Provider
      value={{
        api: createFakeStudioApi(),
        session: { token: "t", username: "ana", expiresAt: "2026-12-15" },
        go: noop,
        signOut: noop,
        live: null,
        setLive: noop,
        now: () => 0,
        cycle,
      }}
    >
      <Shell crumbs={[{ label: "Home" }]} active={active}>
        <p>Body</p>
      </Shell>
    </StudioContext.Provider>,
  );
}

test("the cycle's sidebar: stages in order with their boards and sections, Downstream not clickable, the primary action", () => {
  const markup = inShell({ mode: "cycle", navigation });
  const shown = text(markup);
  expect(shown).toContain("+ New idea");
  const order = [
    "Home",
    "All artifacts",
    "1 · Ideation",
    "2 · Upstream",
    "Evidence and decision",
    "Specs and plans",
    "Fixes",
    "3 · Downstream",
    "Coming",
    "4 · Learning",
    "How it works",
  ].map((label) => shown.indexOf(label));
  expect(order.every((i) => i >= 0)).toBe(true);
  expect(order).toEqual(order.toSorted((a, b) => a - b));
  expect(markup).toMatch(/<button[^>]*disabled[^>]*>.*?Coming/);
  expect(markup).toContain('href="#/stages/upstream/changes"');
  expect(markup).toContain('aria-current="page"');
  expect(shown).toContain("Board 3");
});

test("the primary action is hidden when its flow requires others", () => {
  const needing: Navigation = {
    ...navigation,
    primaryAction: { label: "New change", flow: "change" },
  };
  expect(text(inShell({ mode: "cycle", navigation: needing }))).not.toContain(
    "New change",
  );
});

test("before the flows arrive the sidebar says it loads; in generic mode it is today's", () => {
  expect(text(inShell(null))).toContain("Loading the flows…");
  const generic = text(
    inShell({ mode: "generic", problems: ["x"] }, "artifacts", exampleFlows),
  );
  expect(generic).toContain("Artifacts");
  expect(generic).not.toContain("New idea");
  expect(generic).not.toContain("Ideation");
});

const homeData = (
  waiting: readonly Artifact[],
  reads: HomeData["reads"],
  active: readonly Artifact[] = waiting,
  activity: HomeData["activity"] = [],
): HomeData => ({
  waiting: waiting.map((a) => asSummary(a)),
  moreWaiting: false,
  active: active.map((a) => asSummary(a)),
  moreActive: false,
  reads,
  activity,
  stopped: [],
  resolvable: [],
  launchDecisions: [],
});
const nameOf = (summary: ArtifactSummary) => summaryName(summary, null);

test("Home: the work Studio says waits for the person, worded from each open step", () => {
  const waiting = [deciding, fixing];
  const candidates = waitingReads(waiting.map((a) => asSummary(a)));
  const markup = html(
    <HomeView
      navigation={navigation}
      flows={cycleFlows}
      username="ana"
      data={homeData(
        waiting,
        candidates.map((candidate) => ({
          candidate,
          step:
            candidate.step === "decision"
              ? decisionStep(null)
              : {
                  ...decisionStep(null),
                  flowRun: candidate.flowRun,
                  step: {
                    ...decisionStep(null).step,
                    id: candidate.step,
                    name: "Describe the fix",
                  },
                },
        })),
        cycleArtifacts,
      )}
      nameOf={nameOf}
      full={(id) => cycleArtifacts.find((a) => a.id === id) ?? null}
      go={noop}
    />,
  );
  const shown = text(markup);
  expect(shown).toContain("Hello, ana");
  expect(shown).toContain("Waiting for you 2");
  expect(shown).toContain("Moving forward");
  expect(shown).toContain("Not reacted yet");
  expect(shown).toContain("Fix · Describe the fix");
  expect(shown).not.toContain("could not be read");
});

test("Home lists only what Studio says needs the person, whatever else it read (CI-001)", () => {
  const candidates = waitingReads([asSummary(deciding)]);
  const shown = text(
    html(
      <HomeView
        navigation={navigation}
        flows={cycleFlows}
        username="ana"
        data={homeData(
          [],
          candidates.map((candidate) => ({
            candidate,
            step: decisionStep(null),
          })),
          [deciding],
        )}
        nameOf={nameOf}
        go={noop}
      />,
    ),
  );
  expect(shown).toContain("Nothing is waiting for you.");
  expect(shown).not.toContain("Not reacted yet");
});

test("a failed round on the list waits as a round to ask again, and more work links to the filtered list", () => {
  const failed = {
    ...deciding,
    flowRuns: deciding.flowRuns.map((run) => ({
      ...run,
      steps: run.steps.map((step) =>
        step.state === "open" ? { ...step, state: "failed" as const } : step,
      ),
    })),
  };
  const routes: Route[] = [];
  const markup = html(
    <HomeView
      navigation={navigation}
      flows={cycleFlows}
      username="ana"
      data={{ ...homeData([failed], []), moreWaiting: true, moreActive: true }}
      nameOf={nameOf}
      go={(route) => routes.push(route)}
    />,
  );
  const shown = text(markup);
  expect(shown).toContain("round failed");
  expect(shown).toContain("Ask AI again");
  expect(shown).toContain(
    "More work waits for you than Home shows. See all of it",
  );
  expect(shown).toContain("Home reads the newest active artifacts");
});

test("Home while it reads, and with nothing waiting", () => {
  expect(
    text(
      html(
        <HomeView
          navigation={navigation}
          flows={cycleFlows}
          username="ana"
          data={null}
          nameOf={nameOf}
          go={noop}
        />,
      ),
    ),
  ).toContain("Reading what waits for you…");
  expect(
    text(
      html(
        <HomeView
          navigation={navigation}
          flows={cycleFlows}
          username="ana"
          data={homeData([], [])}
          nameOf={nameOf}
          go={noop}
        />,
      ),
    ),
  ).toContain("Nothing is waiting for you.");
});

test("Home shows a stopped execution to a person who can resolve it, and the stopped ones on their own", () => {
  const run = {
    id: "run",
    execution: { id: "implement", name: "Implement", version: 1 },
    state: "stopped" as const,
    kind: "merge-unknown",
    reason: "The merge result is unknown.",
    canResolve: true,
    startedAt: "2026-12-14T00:00:00Z",
    endedAt: "2026-12-14T00:01:00Z",
    restart: { canRestart: true as const },
  };
  const view = (resolvable: HomeData["resolvable"]) =>
    text(
      html(
        <HomeView
          navigation={navigation}
          flows={cycleFlows}
          username="ana"
          data={{ ...homeData([closed], [], [closed]), resolvable }}
          nameOf={nameOf}
          go={noop}
        />,
      ),
    );
  const shown = view([{ artifact: closed.id, run }]);
  expect(shown).toContain("Execution needs attention");
  expect(shown).toContain("The merge result is unknown.");
  expect(view([])).not.toContain("The merge result is unknown.");
  const stopped = {
    ...asSummary(closed),
    stoppedExecutions: [
      {
        executionRun: "run",
        kind: "merge-unknown",
        reason: "The merge result is unknown.",
      },
    ],
  };
  expect(
    text(html(<StoppedView stopped={[stopped]} nameOf={nameOf} go={noop} />)),
  ).toContain("The merge result is unknown.");
  expect(
    text(html(<StoppedView stopped={[]} nameOf={nameOf} go={noop} />)),
  ).toContain("No stopped executions.");
  const refused = text(
    html(
      <StoppedView
        stopped={null}
        nameOf={nameOf}
        go={noop}
        refusal="Studio did not answer"
        refresh={noop}
      />,
    ),
  );
  expect(refused).toContain("Studio did not answer");
  expect(refused).toContain("Refresh");
  expect(refused).not.toContain("Reading stopped executions");
});

test("Home: the stopped executions filter sits in the filter bar under the header", () => {
  const markup = html(
    <HomeView
      navigation={navigation}
      flows={cycleFlows}
      username="ana"
      data={homeData([], [], [])}
      nameOf={nameOf}
      go={noop}
      filters={<HomeFilters onlyStopped={false} onChange={noop} />}
    />,
  );
  const bar = markup.indexOf('<fieldset class="app-filters"');
  expect(bar).toBeGreaterThan(markup.indexOf("Hello, ana"));
  expect(bar).toBeLessThan(markup.indexOf("Waiting for you"));
  expect(markup.slice(bar)).toMatch(
    /^<fieldset class="app-filters" aria-label="Filters"><label class="app-filters__choice"><input type="checkbox"\/>Stopped executions<\/label><\/fieldset>/,
  );
  expect(html(<HomeFilters onlyStopped={true} onChange={noop} />)).toContain(
    'checked=""',
  );
});

test("Home: with the filter on, the header, the filter and a refused start stay; the stopped view replaces the sections", () => {
  const markup = html(
    <HomeView
      navigation={navigation}
      flows={cycleFlows}
      username="ana"
      data={homeData([], [], [])}
      nameOf={nameOf}
      go={noop}
      refusal="Studio refused the start"
      filters={<HomeFilters onlyStopped={true} onChange={noop} />}
      stopped={<StoppedView stopped={[]} nameOf={nameOf} go={noop} />}
    />,
  );
  const order = [
    "Hello, ana",
    '<fieldset class="app-filters"',
    "Studio refused the start",
    "No stopped executions.",
  ].map((part) => markup.indexOf(part));
  expect(order.every((at) => at >= 0)).toBe(true);
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(markup).not.toContain("Waiting for you");
  expect(markup).not.toContain("Moving forward");
});

test("Home shows an execution waiting for review even without a configured journey", () => {
  const artifact = { ...closed, title: "Review this change" };
  const base = {
    artifact: artifact.id,
    time: "2026-12-09T12:00:00Z",
    executionRun: "run",
  };
  const shown = text(
    html(
      <HomeView
        navigation={{
          primaryAction: null,
          title: null,
          journey: [],
          stages: [],
          meters: [],
        }}
        flows={cycleFlows}
        username="ana"
        data={homeData(
          [],
          [],
          [artifact],
          [
            {
              artifact: artifact.id,
              events: [
                { ...base, position: "1", type: "execution-run.started" },
                {
                  ...base,
                  position: "2",
                  type: "execution-review.wait-changed",
                  waiting: true,
                },
              ],
            },
          ],
        )}
        problems={['the workspace has no valid flow "bet"']}
        nameOf={nameOf}
        go={noop}
      />,
    ),
  );
  expect(shown).toContain("Waiting for you 1");
  expect(shown).toContain("Review this change");
  expect(shown).toContain("Waiting for review");
  expect(shown).toContain("Moving forward");
  expect(shown).toContain('the workspace has no valid flow "bet"');
});

test("Home does not claim an empty inbox when an open step or activity could not be read", () => {
  const candidate = waitingReads([asSummary(deciding)])[0];
  if (!candidate) throw new Error("missing open step");
  const shown = text(
    html(
      <HomeView
        navigation={navigation}
        flows={cycleFlows}
        username="ana"
        data={homeData(
          [deciding],
          [{ candidate, step: null }],
          [closed],
          [{ artifact: closed.id, events: null }],
        )}
        nameOf={nameOf}
        go={noop}
      />,
    ),
  );
  expect(shown).toContain("1 open step could not be read.");
  expect(shown).toContain("Some execution activity could not be read.");
  expect(shown).not.toContain("Nothing is waiting for you.");
});

test("generic Home is today's list with why the navigation file does not match", () => {
  const shown = text(
    html(
      <ArtifactsView
        list={{ ...listStart(allActive), rows: [], pages: 1 }}
        flows={exampleFlows}
        busy={false}
        error={null}
        onStart={noop}
        onFilters={noop}
        onMore={noop}
        onRefresh={noop}
        onUnarchive={noop}
        go={noop}
        problems={['the workspace has no valid flow "bet"']}
      />,
    ),
  );
  expect(shown).toContain(
    "The app's navigation file does not match this workspace, so it lists every artifact:",
  );
  expect(shown).toContain('the workspace has no valid flow "bet"');
  expect(shown).toContain("Start a flow on a new artifact");
});

test("a board: its columns, cards in their step's column, and only the start buttons Studio allows", () => {
  const markup = html(
    <BoardView
      navigation={navigation}
      stage={upstream}
      flows={cycleFlows}
      artifacts={cycleArtifacts}
      title={(a) => (a.id === deciding.id ? "Pix limit" : artifactName(a))}
      busy={false}
      error={null}
      onStart={noop}
      go={noop}
    />,
  );
  const shown = text(markup);
  for (const label of [
    "Test the riskiest assumption",
    "Decide",
    "Thin spec",
    "Plan",
    "Other steps",
    "Finished",
  ])
    expect(shown).toContain(label);
  expect(shown).toContain("Pix limit");
  expect(shown).toContain("AI is writing");
  expect(shown).toContain("+ New fix");
  expect(shown).not.toContain("New change");
  expect(markup).toContain("--columns:6");
});

test("a refused start shows on the board", () => {
  expect(
    text(
      html(
        <BoardView
          navigation={navigation}
          stage={upstream}
          flows={cycleFlows}
          artifacts={[]}
          title={artifactName}
          busy={false}
          error="Studio refused: requirements-unmet"
          onStart={noop}
          go={noop}
        />,
      ),
    ),
  ).toContain("Not started Studio refused: requirements-unmet");
});

test("a section lists the artifacts whose latest flow is its own; a missing one says so", () => {
  const changes = upstream.sections[1];
  if (changes === undefined) throw new Error("no section");
  const shown = text(
    html(
      <SectionView
        stage={upstream}
        section={changes}
        artifacts={cycleArtifacts}
        title={artifactName}
        go={noop}
      />,
    ),
  );
  expect(shown).toContain("Specs and plans");
  expect(shown).toContain(artifactName(specifying));
  expect(shown).not.toContain(artifactName(fixing));
  expect(text(html(<MissingView what='A stage "x" with a board' />))).toContain(
    'A stage "x" with a board does not exist in the app\'s navigation file.',
  );
});

test("the journey: each flow's state, the next action and the current step's latest version", () => {
  const shown = text(
    html(
      <JourneyView
        artifact={deciding}
        navigation={navigation}
        flows={cycleFlows}
        current={decisionStep("ana")}
        title="Pix limit"
        busy={false}
        error={null}
        onStart={noop}
        go={noop}
      />,
    ),
  );
  expect(shown).toContain("Pix limit");
  expect(shown).toContain("Flow idea Idea Finished");
  expect(shown).toContain("Flow bet Bet Running Decide · step 2 of 2");
  expect(shown).toContain("Flow change Change Blocked Waits for Bet to finish");
  expect(shown).toContain("Open Decide");
  expect(shown).toContain("1 of 2 people · missing engineering");
  expect(shown).toContain("Latest version of Decide · v2");
  expect(shown).toContain("Build it with a reduced scope.");
});

test("the journey shows the artifact's tags, and nothing without them (specs/109-artifact-tags)", () => {
  const view = (artifact: typeof deciding) =>
    html(
      <JourneyView
        artifact={artifact}
        navigation={navigation}
        flows={cycleFlows}
        current={decisionStep("ana")}
        title="Pix limit"
        busy={false}
        error={null}
        onStart={noop}
        go={noop}
      />,
    );
  const tagged = view({ ...deciding, tags: ["hotfix", "team:payments"] });
  expect(text(tagged)).toContain("Tags: hotfix team:payments");
  expect(tagged).toContain('<span class="cz-tag cz-tag--blue">hotfix</span>');
  expect(text(view(deciding))).not.toContain("Tags:");
});

test("the journey shows a writing round's running time, its Runner and a retry (spec 012)", () => {
  const open = decisionStep("ana");
  const shown = text(
    html(
      <JourneyView
        artifact={deciding}
        navigation={navigation}
        flows={cycleFlows}
        current={{
          ...open,
          step: { ...open.step, state: "writing" },
          round: {
            state: "writing",
            attempts: 1,
            startedAt: "2026-12-08T12:00:00.000Z",
            attempt: 2,
            attemptLimit: 3,
            runner: "runner-a",
          },
          actions: [],
        }}
        title="Pix limit"
        busy={false}
        error={null}
        onStart={noop}
        go={noop}
      />,
    ),
  );
  expect(shown).toContain("AI is writing version 3.");
  expect(shown).toMatch(
    /Running for \d+ (min \d+ )?s\. Runner runner-a took it\./,
  );
  expect(shown).toContain("Trying again: attempt 2 of 3.");
});

test("an idle artifact offers to start the next flow; other flows show apart", () => {
  const idle = text(
    html(
      <JourneyView
        artifact={framed}
        navigation={navigation}
        flows={cycleFlows}
        current={null}
        title="Pix"
        busy={false}
        error={null}
        onStart={noop}
        go={noop}
      />,
    ),
  );
  expect(idle).toContain("Start Bet");
  expect(idle).toContain("Waits for Bet to finish");
  expect(idle).toContain("Start another flow here");
  expect(idle).toContain("Fix");
  const lane = text(
    html(
      <JourneyView
        artifact={fixing}
        navigation={navigation}
        flows={cycleFlows}
        current={null}
        title="Timeout"
        busy={false}
        error={null}
        onStart={noop}
        go={noop}
      />,
    ),
  );
  expect(lane).toContain("Other flows here");
  expect(lane).toContain("Describe the fix · step 1 of 2");
  const done = text(
    html(
      <JourneyView
        artifact={closed}
        navigation={navigation}
        flows={cycleFlows}
        current={null}
        title="Closed"
        busy={false}
        error={null}
        onStart={noop}
        go={noop}
      />,
    ),
  );
  expect(done).toContain("Every flow of the journey finished here.");
});

test("How it works: flows with requirements, steps and rules, the catalog, and the stages", () => {
  const shown = text(
    html(
      <HowItWorksView
        flows={cycleFlows}
        catalog={{
          components: {
            textarea: {
              description: "Several lines of free text.",
              value: "value",
              props: { label: { type: "string", required: true } },
            },
          },
        }}
        resolved={{ mode: "cycle", navigation }}
      />,
    ),
  );
  expect(shown).toContain("bet Bet version 1 Idea");
  expect(shown).toContain("2 people · product, engineering");
  expect(shown).toContain("Form: people fill it");
  expect(shown).toContain(
    "textarea Several lines of free text. label (string, required)",
  );
  expect(shown).toContain(
    "Board: bet.evidence, bet.decision, change.spec, change.plan",
  );
  expect(shown).toContain("Its start button is hidden");
  const generic = text(
    html(
      <HowItWorksView
        flows={exampleFlows}
        catalog={null}
        resolved={{
          mode: "generic",
          problems: ['the workspace has no valid flow "bet"'],
        }}
      />,
    ),
  );
  expect(generic).toContain("Does not match");
  expect(generic).toContain('the workspace has no valid flow "bet"');
  expect(generic).toContain("broken.yaml");
});

const on: StepHandlers = {
  type: noop,
  leave: noop,
  comment: async () => true,
  react: noop,
  retry: noop,
  go: noop,
};

test("a step in the cycle: the eyebrow, the artifact's title, its flows and the meter", () => {
  const data = specStep(290);
  const run = specifying.flowRuns.find((r) => r.id === "r4c") ?? null;
  const page = stepPage(data, run, "ana", knownComponents, {});
  const markup = html(
    <StepView
      step={data}
      run={run}
      page={page}
      drafts={{}}
      dropped={[]}
      error={null}
      busy={false}
      on={on}
      cycle={{
        eyebrow: `Artifact ${specifying.id.slice(0, 8)} · requires Bet`,
        subtitle: "Instant Pix limit",
        journey: journey(navigation, cycleFlows, specifying),
        meter: meter(navigation, "change", "spec", page.fields),
      }}
    />,
  );
  const shown = text(markup);
  expect(shown).toContain("requires Bet · Change · step 1 of 2");
  expect(shown).toContain("Instant Pix limit");
  expect(shown).toContain("Thin Thin spec · 3 fields · 290 words · 2 min read");
  expect(shown).toContain("Flows of this artifact");
  expect(shown).toContain("Now");
  const long = stepPage(specStep(620), run, "ana", knownComponents, {});
  expect(
    text(
      html(
        <StepView
          step={specStep(620)}
          run={run}
          page={long}
          drafts={{}}
          dropped={[]}
          error={null}
          busy={false}
          on={on}
          cycle={{
            eyebrow: "Artifact",
            subtitle: "x",
            journey: journey(navigation, cycleFlows, specifying),
            meter: meter(navigation, "change", "spec", long.fields),
          }}
        />,
      ),
    ),
  ).toContain(
    "Long Long spec · 3 fields · 620 words · 4 min read · over 500 words",
  );
  const plain = text(
    html(
      <StepView
        step={data}
        run={run}
        page={page}
        drafts={{}}
        dropped={[]}
        error={null}
        busy={false}
        on={on}
      />,
    ),
  );
  expect(plain).not.toContain("Flows of this artifact");
  expect(plain).not.toContain("min read");
});

test("a failed read of the flows or artifacts shows on Home, a board and a section, and a refused catalog on How it works", () => {
  const refusal = "Studio does not answer";
  expect(
    text(
      html(
        <HomeView
          navigation={navigation}
          flows={cycleFlows}
          username="ana"
          data={homeData([], [], cycleArtifacts)}
          nameOf={nameOf}
          go={noop}
          refusal={refusal}
        />,
      ),
    ),
  ).toContain(`Not read ${refusal}`);
  expect(
    text(
      html(
        <BoardView
          navigation={navigation}
          stage={upstream}
          flows={cycleFlows}
          artifacts={null}
          title={artifactName}
          busy={false}
          error={null}
          onStart={noop}
          go={noop}
          refusal={refusal}
        />,
      ),
    ),
  ).toContain(`Not read ${refusal}`);
  const changes = upstream.sections[1];
  if (changes === undefined) throw new Error("no section");
  expect(
    text(
      html(
        <SectionView
          stage={upstream}
          section={changes}
          artifacts={cycleArtifacts}
          title={artifactName}
          go={noop}
          refusal={refusal}
        />,
      ),
    ),
  ).toContain(`Not read ${refusal}`);
  const how = text(
    html(
      <HowItWorksView
        flows={cycleFlows}
        catalog={null}
        resolved={{ mode: "cycle", navigation }}
        catalogRefusal={refusal}
      />,
    ),
  );
  expect(how).toContain(refusal);
  expect(how).not.toContain("Loading the catalog…");
});

test("the journey's stage pills after a rerun: Execution is the one current stage, Reviews, PR and Merge are grey; the header offers Rename", () => {
  const base = {
    artifact: deciding.id,
    time: "2026-12-09T10:00:00Z",
    executionRun: "11111111-1111-4111-8111-111111111111",
  };
  const markup = html(
    <JourneyView
      artifact={deciding}
      navigation={{
        ...navigation,
        path: ["Execution", "Reviews", "PR", "Merge"],
        pathRules: [
          {
            label: "Execution",
            started: "execution-run.started",
            finished: "execution-run.finished",
          },
          { label: "Reviews", executionStep: "review-go" },
          {
            label: "PR",
            started: "pull-request.branch-updated",
            finished: "pull-request.merged",
          },
          {
            label: "Merge",
            started: "execution-review.wait-changed",
            finished: "pull-request.merged",
          },
        ],
      }}
      flows={cycleFlows}
      current={decisionStep("ana")}
      title="Pix limit"
      busy={false}
      error={null}
      onStart={noop}
      onRename={async () => null}
      go={noop}
      events={[
        { ...base, position: "1", type: "execution-run.started" },
        {
          ...base,
          position: "2",
          type: "execution-step.ended",
          step: "review-go",
          outcome: "done",
        },
        { ...base, position: "3", type: "pull-request.branch-updated" },
        { ...base, position: "4", type: "execution-run.restart-requested" },
      ]}
    />,
  );
  expect(markup).toMatch(
    /class="app-pill app-pill--blue" aria-label="Execution: current stage" aria-current="step"/,
  );
  for (const label of ["Reviews", "PR", "Merge"])
    expect(markup).toContain(
      `class="app-pill app-pill--grey" aria-label="${label}: not reached yet"`,
    );
  expect(markup.match(/aria-current="step"/g)).toHaveLength(1);
  expect(text(markup)).toContain("Rename");
});

test("the journey of a reopened flow lists the reopening with its reason and the superseded run (specs/110-reopen-step)", () => {
  const markup = html(
    <JourneyView
      artifact={reopenedBet}
      navigation={navigation}
      flows={cycleFlows}
      current={null}
      title="Pix installments"
      busy={false}
      error={null}
      onStart={noop}
      go={noop}
    />,
  );
  const t = text(markup);
  expect(markup).toContain('aria-label="Reopenings"');
  expect(t).toContain(
    "Bet , flow run 3: Reopened from Decide by bea on 2026-12-07 11:00 UTC",
  );
  expect(t).toContain("The numbers changed after the pilot.");
  expect(markup).toContain(
    '<span class="cz-tag cz-tag--neutral">Superseded</span>',
  );
  expect(t).toContain("Flow run 2, as it was");
  expect(t).toContain("Decide · step 2 of 2");
  const plain = html(
    <JourneyView
      artifact={deciding}
      navigation={navigation}
      flows={cycleFlows}
      current={null}
      title="Pix"
      busy={false}
      error={null}
      onStart={noop}
      go={noop}
    />,
  );
  expect(plain).not.toContain("Reopenings");
});

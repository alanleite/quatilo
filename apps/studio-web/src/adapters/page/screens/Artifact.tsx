// One artifact: its flow runs with their steps, starting a flow on it,
// renaming it, and archiving it (specs/037-artifact-archive).
import { type ReactNode, useEffect, useState } from "react";
import type {
  Artifact,
  ArtifactEvent,
  Flows,
  Step,
} from "../../../domain/api.ts";
import { isApiRefusal } from "../../../domain/api.ts";
import {
  artifactName,
  currentStep,
  finishedFlows,
  moment,
  runningRun,
  type StartOptions,
  startOptions,
  stepNav,
} from "../../../domain/artifacts.ts";
import {
  type Journey,
  type JourneyEntry,
  journey,
  journeyText,
  type NextAction,
  nextAction,
  pathProgress,
  ruleProgress,
} from "../../../domain/cycle.ts";
import { valueText } from "../../../domain/fields.ts";
import type { Navigation } from "../../../domain/navigation.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { reopenedFrom, runTag, supersededBy } from "../../../domain/reopen.ts";
import type { Route } from "../../../domain/route.ts";
import { writingBanner } from "../../../domain/step-page.ts";
import { useFollow } from "../follow-hook.ts";
import { FeedbackMessage } from "../kit/components.tsx";
import { Button, Tag, type TagTone } from "../kit/elements.tsx";
import { PageHeader, ReviewLayout } from "../kit/layout.tsx";
import { StepNav } from "../kit/review.tsx";
import { type OnRename, RenameTitle } from "../rename.tsx";
import { Shell } from "../shell.tsx";
import { startFlow } from "../start.ts";
import { useStudio } from "../studio.tsx";
import { Writing } from "../writing.tsx";
import { ArchivePanel, archiveWith, type OnArchive } from "./Archived.tsx";
import { ChangeNav } from "./ArtifactEvents.tsx";
import { StartFlow } from "./Artifacts.tsx";
import { LibraryPanel } from "./Library.tsx";
import { LaunchLinks } from "./Launch.tsx";
import { useLoad } from "./load.ts";
import { ReopenHistory } from "./Reopen.tsx";

export function ArtifactView({
  artifact,
  flows,
  busy,
  error,
  onStart,
  onRename,
  onArchive,
  go,
}: {
  artifact: Artifact;
  flows: Flows | null;
  busy: boolean;
  error: string | null;
  onStart: (flow: string) => void;
  onRename?: OnRename | undefined;
  /** Given when the page may archive or unarchive the artifact. */
  onArchive?: OnArchive | undefined;
  go: (route: Route) => void;
}) {
  const runs = artifact.flowRuns.toSorted((a, b) => b.ordinal - a.ordinal);
  return (
    <div className="app-page">
      <PageHeader
        eyebrow="Artifact"
        title={artifactName(artifact)}
        actions={
          onRename ? (
            <RenameTitle title={artifactName(artifact)} onRename={onRename} />
          ) : undefined
        }
        intro={`Created by ${artifact.createdBy} on ${moment(artifact.createdAt)} UTC. Id ${artifact.id}.`}
        onBack={() => go({ screen: "artifacts" })}
        backLabel="Artifacts"
      />
      {onArchive ? (
        <ArchivePanel artifact={artifact} onArchive={onArchive} />
      ) : null}
      <ChangeNav id={artifact.id} active="work" go={go} />
      {error ? (
        <div className="app-notice">
          <FeedbackMessage title="Not done" text={error} />
        </div>
      ) : null}
      <div className="app-stack">
        <LaunchLinks artifact={artifact} />
        <ArtifactTags artifact={artifact} />
        {finishedFlows(artifact).length > 0 ? (
          <p className="app-tags">
            Finished here:{" "}
            {finishedFlows(artifact).map((name) => (
              <Tag key={name} tone="green" label={`${name} ✓`} />
            ))}
          </p>
        ) : null}
        {runs.length === 0 ? (
          <p className="app-empty">No flow run yet.</p>
        ) : (
          runs.map((run) => {
            const tag = runTag(run);
            const replaced = supersededBy(run, artifact);
            const from = reopenedFrom(run, artifact);
            return (
              <section key={run.id} className="cz-card">
                <h2 className="cz-card__heading">
                  {run.flow.name} <Tag tone={tag.tone} label={tag.label} />
                </h2>
                <p>
                  Flow run {run.ordinal}, started by {run.startedBy} on{" "}
                  {moment(run.startedAt)} UTC
                  {run.finishedAt
                    ? `, finished ${moment(run.finishedAt)} UTC`
                    : ""}
                  .
                </p>
                {from === null ? null : (
                  <div className="app-reopened">
                    <p>
                      <strong>{from.text}:</strong>
                    </p>
                    <p className="app-reopened__reason">{from.reason}</p>
                  </div>
                )}
                {replaced === null ? null : (
                  <p className="app-note">
                    {replaced.text}{" "}
                    {replaced.open === null ? null : (
                      <button
                        type="button"
                        className="app-link"
                        onClick={() =>
                          replaced.open &&
                          go({
                            screen: "step",
                            flowRun: replaced.open.flowRun,
                            step: replaced.open.step,
                          })
                        }
                      >
                        {replaced.open.label}
                      </button>
                    )}
                  </p>
                )}
                <StepNav
                  heading="Steps"
                  steps={stepNav(run, "").map((s) => ({ ...s }))}
                  onSelect={(step) =>
                    go({ screen: "step", flowRun: run.id, step })
                  }
                />
              </section>
            );
          })
        )}
        {flows === null ? null : (
          <StartFlow
            title="Start a flow on this artifact"
            options={startOptions(flows, artifact)}
            busy={busy}
            onStart={onStart}
          />
        )}
      </div>
    </div>
  );
}

const journeyTone: Readonly<Record<JourneyEntry["state"]["kind"], TagTone>> = {
  finished: "green",
  running: "purple",
  superseded: "neutral",
  "can-start": "blue",
  blocked: "neutral",
  waiting: "neutral",
  unavailable: "neutral",
};

const journeyLabel: Readonly<Record<JourneyEntry["state"]["kind"], string>> = {
  finished: "Finished",
  running: "Running",
  superseded: "Superseded",
  "can-start": "Can start",
  blocked: "Blocked",
  waiting: "Waiting",
  unavailable: "Not available",
};

/** The tags the artifact's flows gave it, as Studio answers them; nothing without any. */
function ArtifactTags({ artifact }: { artifact: Artifact }) {
  const tags = artifact.tags ?? [];
  return tags.length === 0 ? null : (
    <p className="app-tags">
      Tags:{" "}
      {tags.map((tag) => (
        <Tag key={tag} tone="blue" label={tag} />
      ))}
    </p>
  );
}

function JourneyCard({
  entry,
  current,
  go,
}: {
  entry: JourneyEntry;
  current: boolean;
  go: (route: Route) => void;
}) {
  const open =
    entry.flowRun !== null && entry.step !== null
      ? { screen: "step" as const, flowRun: entry.flowRun, step: entry.step }
      : null;
  return (
    <div
      className={`app-journey__card${current ? " app-journey__card--current" : ""}${entry.state.kind === "blocked" || entry.state.kind === "unavailable" ? " app-journey__card--off" : ""}`}
    >
      <span className="app-journey__flow">Flow {entry.flow}</span>
      {open ? (
        <button type="button" className="app-link" onClick={() => go(open)}>
          <strong>{entry.name}</strong>
        </button>
      ) : (
        <strong>{entry.name}</strong>
      )}
      <span>
        <Tag
          tone={journeyTone[entry.state.kind]}
          label={journeyLabel[entry.state.kind]}
        />
      </span>
      <small>
        {entry.state.kind === "finished"
          ? entry.state.finishedAt
            ? `On ${moment(entry.state.finishedAt)} UTC`
            : "Finished"
          : journeyText(entry.state)}
      </small>
    </div>
  );
}

function NextPanel({
  next,
  busy,
  onStart,
  go,
  where,
}: {
  next: NextAction;
  busy: boolean;
  onStart: (flow: string) => void;
  go: (route: Route) => void;
  /** The sidebar's panel, or the one atop the page that narrow screens show instead. */
  where: "side" | "inline";
}) {
  return (
    <section className={`app-next app-next--${where}`} aria-label="Next action">
      <span className="cz-kicker">Next action</span>
      <p className="app-next__text">{next.text}</p>
      {next.kind === "start" ? (
        <Button disabled={busy} onClick={() => onStart(next.flow)}>
          {next.label}
        </Button>
      ) : next.kind === "none" ? null : (
        <Button
          variant={next.kind === "wait" ? "secondary" : "primary"}
          onClick={() =>
            go({ screen: "step", flowRun: next.flowRun, step: next.step })
          }
        >
          {next.label}
        </Button>
      )}
    </section>
  );
}

/** The other flows that can start here: those outside the journey, which the next action never offers. */
const outsideJourney = (
  options: StartOptions,
  navigation: Navigation,
): StartOptions => ({
  ...options,
  flows: options.flows.filter((f) => !navigation.journey.includes(f.id)),
  blocked: options.blocked.filter((b) => !navigation.journey.includes(b.id)),
  reason: null,
});

export function JourneyView({
  artifact,
  navigation,
  flows,
  current,
  title,
  busy,
  error,
  onStart,
  onRename,
  onArchive,
  go,
  events = null,
  library,
}: {
  artifact: Artifact;
  navigation: Navigation;
  flows: Flows;
  /** The running flow's current step, when it could be read. */
  current: Step | null;
  title: string;
  busy: boolean;
  error: string | null;
  onStart: (flow: string) => void;
  onRename?: OnRename | undefined;
  /** Given when the page may archive or unarchive the artifact. */
  onArchive?: OnArchive | undefined;
  go: (route: Route) => void;
  events?: readonly ArtifactEvent[] | null;
  library?: ReactNode;
}) {
  const path: Journey = journey(navigation, flows, artifact);
  const next = nextAction(artifact, path, current);
  const running = runningRun(artifact);
  const others = outsideJourney(startOptions(flows, artifact), navigation);
  const version = current?.current ?? null;
  const writing = current === null ? null : writingBanner(current);
  const shown = (version?.fields ?? []).filter(
    (f) => f.readOnly && f.value !== undefined && f.value !== null,
  );
  const sidebar = (
    <>
      <NextPanel
        next={next}
        busy={busy}
        onStart={onStart}
        go={go}
        where="side"
      />
      {current !== null ? (
        <section className="app-next" aria-label="Current step">
          <span className="cz-kicker">Current step</span>
          <p className="app-next__text">
            <strong>{current.step.name}</strong>
          </p>
          <p className="cz-caption">{ruleProgress(current)}</p>
          {current.rule.missingRoles.length > 0 ? (
            <div className="app-roles">
              {current.rule.missingRoles.map((role) => (
                <Tag key={role} tone="amber" label={`${role}: needed`} />
              ))}
            </div>
          ) : null}
          <ul className="app-reactions">
            {(version?.reactions ?? []).map((r) => (
              <li key={r.person}>
                <strong>{r.person}</strong>{" "}
                {r.reaction === "approve" ? "approved" : "requested a revision"}
                {r.counts ? "" : " · does not count"}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
  return (
    <ReviewLayout sidebar={sidebar} sidebarLabel="Next action">
      <PageHeader
        eyebrow={`Artifact ${artifact.id.slice(0, 8)} · created by ${artifact.createdBy} on ${moment(artifact.createdAt)} UTC`}
        title={title}
        actions={
          onRename ? (
            <RenameTitle title={title} onRename={onRename} />
          ) : undefined
        }
        onBack={() => go({ screen: "home" })}
        backLabel="Home"
      />
      {onArchive ? (
        <ArchivePanel artifact={artifact} onArchive={onArchive} />
      ) : null}
      <ChangeNav
        id={artifact.id}
        active="work"
        go={go}
        path={navigation.path ?? path.entries.map((entry) => entry.name)}
        workLabel={navigation.workLabel}
        executionLabel={navigation.executionLabel}
        progress={
          navigation.pathRules
            ? pathProgress(navigation.pathRules, artifact, events)
            : []
        }
      />
      <ArtifactTags artifact={artifact} />
      <LaunchLinks artifact={artifact} />
      <NextPanel
        next={next}
        busy={busy}
        onStart={onStart}
        go={go}
        where="inline"
      />
      {error ? (
        <div className="app-notice">
          <FeedbackMessage title="Not done" text={error} />
        </div>
      ) : null}
      <h2 className="app-h">
        The journey
        <small>each flow runs once on an artifact, in this order</small>
      </h2>
      <ol className="app-journey">
        {path.entries.map((entry, index) => (
          <li key={entry.flow}>
            {index > 0 ? (
              <span className="app-arrow" aria-hidden="true">
                →
              </span>
            ) : null}
            <JourneyCard
              entry={entry}
              current={running?.flow.id === entry.flow}
              go={go}
            />
          </li>
        ))}
      </ol>
      {path.others.length > 0 ? (
        <>
          <h2 className="app-h">
            Other flows here<small>flows outside the journey</small>
          </h2>
          <ol className="app-journey">
            {path.others.map((entry) => (
              <li key={entry.flowRun ?? entry.flow}>
                <JourneyCard
                  entry={entry}
                  current={running?.id === entry.flowRun}
                  go={go}
                />
              </li>
            ))}
          </ol>
        </>
      ) : null}
      <ReopenHistory artifact={artifact} go={go} />
      {running !== null && current !== null ? (
        <section className="cz-card app-latest">
          <h2 className="cz-card__heading">
            Latest version of {current.step.name}
            {version ? ` · v${version.number}` : ""}
          </h2>
          {writing !== null ? <Writing banner={writing} /> : null}
          {version === null ? (
            writing === null ? (
              <p className="app-empty">No version yet.</p>
            ) : null
          ) : shown.length === 0 ? (
            <p className="app-empty">
              No field filled by AI in this version; open the step to see its
              inputs.
            </p>
          ) : (
            <dl className="app-kv">
              {shown.map((f) => (
                <div key={f.name}>
                  <dt>
                    {typeof f.props.label === "string" ? f.props.label : f.name}
                  </dt>
                  <dd>{valueText(f.value ?? null)}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ) : null}
      {others.flows.length > 0 || others.blocked.length > 0 ? (
        <div className="app-stack app-others">
          <StartFlow
            title="Start another flow here"
            options={others}
            busy={busy}
            onStart={onStart}
          />
        </div>
      ) : null}
      {library}
    </ReviewLayout>
  );
}

type Loaded = Readonly<{
  artifact: Artifact;
  current: Step | null;
  events: readonly ArtifactEvent[] | null;
}>;

export function ArtifactScreen({ id }: { id: string }) {
  const { api, session, go, cycle } = useStudio();
  const loaded = useLoad<Loaded>(async () => {
    const artifact = await api.artifact(session.token, id);
    if (isApiRefusal(artifact)) return artifact;
    const activity = await api.artifactEvents(session.token, id);
    const events = isApiRefusal(activity) ? null : activity.events;
    const running = runningRun(artifact);
    const step = running === null ? null : currentStep(running);
    if (running === null || step === null)
      return { artifact, current: null, events };
    const read = await api.step(session.token, running.id, step.id);
    return { artifact, current: isApiRefusal(read) ? null : read, events };
  }, `artifact:${id}`);
  const flows = useLoad(() => api.flows(session.token), "flows");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useFollow(id, loaded.reload);
  const { reload: reloadCycle } = cycle;
  // A change on the artifact may change its title too.
  useEffect(() => {
    if (loaded.data) reloadCycle();
  }, [loaded.data, reloadCycle]);
  const artifact = loaded.data?.artifact ?? null;
  const resolved = cycle.resolved;
  const name = artifact ? cycle.title(artifact) : id.slice(0, 8);
  const refusal = loaded.refusal ?? flows.refusal;
  const onStart = (flow: string) => {
    setBusy(true);
    setError(null);
    void startFlow(api, session.token, flow, id).then((answer) => {
      setBusy(false);
      if ("kind" in answer) {
        setError(refusalText(answer));
        loaded.reload();
      } else if (answer.screen === "artifact") loaded.reload();
      else go(answer);
    });
  };
  const onArchive = archiveWith(api, session.token, id, loaded.reload);
  const onRename: OnRename = async (title) => {
    const answer = await api.renameArtifact(session.token, id, title);
    if (isApiRefusal(answer)) return refusalText(answer);
    loaded.reload();
    return null;
  };
  return (
    <Shell
      crumbs={[
        resolved?.mode === "cycle"
          ? { label: "Home", route: { screen: "home" } }
          : { label: "Artifacts", route: { screen: "artifacts" } },
        { label: name },
      ]}
      active=""
    >
      {artifact === null ? (
        <p className="app-page">
          {loaded.refusal ? refusalText(loaded.refusal) : "Loading…"}
        </p>
      ) : resolved?.mode === "cycle" && flows.data !== null ? (
        <JourneyView
          artifact={artifact}
          navigation={resolved.navigation}
          flows={flows.data}
          current={loaded.data?.current ?? null}
          title={name}
          busy={busy}
          error={error ?? (refusal ? refusalText(refusal) : null)}
          onStart={onStart}
          onRename={onRename}
          onArchive={onArchive}
          go={go}
          events={loaded.data?.events ?? null}
          library={
            <LibraryPanel
              artifact={artifact.id}
              archived={artifact.archived === true}
              flowRuns={artifact.flowRuns}
              embedded
            />
          }
        />
      ) : (
        <ArtifactView
          artifact={artifact}
          flows={flows.data}
          busy={busy}
          error={error ?? (refusal ? refusalText(refusal) : null)}
          go={go}
          onStart={onStart}
          onRename={onRename}
          onArchive={onArchive}
        />
      )}
      {artifact?.executionRuns?.some((run) => run.state === "stopped") ? (
        <div className="app-page">
          <section className="cz-card" aria-label="Pending execution">
            <h2>Execution needs attention</h2>
            {artifact.executionRuns
              .filter((run) => run.state === "stopped")
              .map((run) => (
                <p key={run.id}>
                  {run.reason ?? run.kind ?? "Merge outcome needs attention."}
                </p>
              ))}
            <Button onClick={() => go({ screen: "execution", id })}>
              View execution
            </Button>
          </section>
        </div>
      ) : null}
      {artifact && !(resolved?.mode === "cycle" && flows.data !== null) ? (
        <LibraryPanel
          artifact={artifact.id}
          archived={artifact.archived === true}
          flowRuns={artifact.flowRuns}
        />
      ) : null}
    </Shell>
  );
}

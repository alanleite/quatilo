import {
  type Dispatch,
  type ReactNode,
  type SetStateAction,
  useEffect,
  useState,
} from "react";
import {
  type ArtifactEvent,
  type ExecutionRunView,
  isApiRefusal,
} from "../../../domain/api.ts";
import {
  describeArtifactEvent,
  type EventState,
  emptyEvents,
  eventTime,
  executionProgress,
  safeEventUrl,
  timelineSections,
} from "../../../domain/artifact-events.ts";
import {
  latestRerun,
  type PillTone,
  pathProgress,
  stagePills,
} from "../../../domain/cycle.ts";
import {
  type ExecutionEntry,
  executionEntries,
} from "../../../domain/executions.ts";
import { refusalText } from "../../../domain/refusal.ts";
import type { Route } from "../../../domain/route.ts";
import type { StudioApi } from "../../../ports.ts";
import { followArtifactEvents } from "../follow-events.ts";
import { useFollow } from "../follow-hook.ts";
import { Field } from "../kit/components.tsx";
import { Button, Tag } from "../kit/elements.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { LaunchLinks } from "./Launch.tsx";
import { useLoad } from "./load.ts";
import { type OnRestart, RerunPanel } from "./Rerun.tsx";

const pillMarks: Readonly<Record<PillTone, string>> = {
  green: "✓ ",
  blue: "● ",
  grey: "○ ",
  red: "× ",
};

type Resolution = Readonly<{
  note: string;
  status: string | null;
  busy: boolean;
}>;

export function ResolutionPanel({
  run,
  token,
  artifact,
  api,
  resolution,
  setResolution,
  reload,
}: {
  run: ExecutionRunView;
  token: string;
  artifact: string;
  api: Pick<StudioApi, "resolveExecutionRun">;
  resolution: Resolution;
  setResolution: Dispatch<SetStateAction<Resolution>>;
  reload: () => void;
}) {
  const { note, status, busy } = resolution;
  return (
    <section className="app-page cz-card" aria-label="Pending execution">
      <h2>Execution needs attention</h2>
      <p>{run.reason ?? run.kind ?? "Merge outcome needs attention."}</p>
      <p>
        {run.rolloutWait?.kind === "resource-check"
          ? "The execution can resume if the required resources are confirmed. Recording a resolution ends it without merging or launching."
          : run.rolloutWait?.kind === "external-merge"
            ? "An external merge cannot launch this execution. Record a resolution to close it."
            : "Resolve the situation in the code host before recording it here."}
      </p>
      <Field label="Resolution note">
        {(control) => (
          <textarea
            {...control}
            className="cz-textarea"
            value={note}
            onChange={(event) => {
              const value = event.target.value;
              setResolution((current) => ({ ...current, note: value }));
            }}
          />
        )}
      </Field>
      <Button
        disabled={
          !run.canResolve || run.resolutionPending || !note.trim() || busy
        }
        onClick={async () => {
          setResolution((current) => ({
            ...current,
            busy: true,
            status: "Recording resolution…",
          }));
          const answer = await api.resolveExecutionRun(
            token,
            artifact,
            run.id,
            note,
          );
          setResolution((current) => ({
            ...current,
            busy: false,
            status: isApiRefusal(answer)
              ? refusalText(answer)
              : "Resolution recorded; waiting for the Orchestrator.",
          }));
          reload();
        }}
      >
        Resolved
      </Button>
      {run.resolutionPending && run.canResolve ? (
        <p role="status">Resolution recorded; waiting for the Orchestrator.</p>
      ) : !run.canResolve ? (
        <p>A restart role is required.</p>
      ) : null}
      {status ? <p role="status">{status}</p> : null}
    </section>
  );
}

export function ChangeNav({
  id,
  active,
  go,
  path = [],
  workLabel = "Work",
  executionLabel = "Execution and PR",
  progress = [],
}: {
  id: string;
  active: "work" | "execution";
  go: (route: Route) => void;
  path?: readonly string[];
  workLabel?: string;
  executionLabel?: string;
  progress?: readonly Readonly<{ label: string; state: string }>[];
}) {
  return (
    <>
      {path.length > 0 ? (
        <ol className="app-path-line" aria-label="Progress of the change">
          {stagePills(path, progress).map((pill) => (
            <li
              key={pill.label}
              className={`app-pill app-pill--${pill.tone}`}
              aria-label={pill.description}
              aria-current={pill.current ? "step" : undefined}
              title={pill.description}
            >
              <span aria-hidden="true">{pillMarks[pill.tone]}</span>
              {pill.label}
            </li>
          ))}
        </ol>
      ) : null}
      <nav className="app-change-tabs" aria-label="Change views">
        <button
          type="button"
          aria-current={active === "work" ? "page" : undefined}
          onClick={() => go({ screen: "artifact", id })}
        >
          {workLabel}
        </button>
        <button
          type="button"
          aria-current={active === "execution" ? "page" : undefined}
          onClick={() => go({ screen: "execution", id })}
        >
          {executionLabel}
        </button>
      </nav>
    </>
  );
}

export function ExecutionScreen({ id }: { id: string }) {
  const { api, session, go, cycle } = useStudio();
  const [progress, setProgress] = useState<string | null>(null);
  const [events, setEvents] = useState<readonly ArtifactEvent[] | null>(null);
  const [resolution, setResolution] = useState<Resolution>({
    note: "",
    status: null,
    busy: false,
  });
  const loaded = useLoad(
    () => api.artifact(session.token, id),
    `artifact:${id}`,
  );
  useFollow(id, loaded.reload);
  const artifact =
    loaded.data ?? cycle.artifacts?.find((entry) => entry.id === id);
  const onRestart: OnRestart = async (run, note) => {
    const answer = await api.restartExecutionRun(
      session.token,
      id,
      run,
      "from-scratch",
      note,
    );
    loaded.reload();
    return isApiRefusal(answer) ? refusalText(answer) : null;
  };
  const title = artifact ? cycle.title(artifact) : id.slice(0, 8);
  const stopped = artifact?.executionRuns?.find(
    (run) => run.state === "stopped",
  );
  const navigation =
    cycle.resolved?.mode === "cycle" ? cycle.resolved.navigation : null;
  return (
    <Shell
      crumbs={[
        { label: "Home", route: { screen: "home" } },
        { label: title, route: { screen: "artifact", id } },
        { label: navigation?.executionLabel ?? "Execution and PR" },
      ]}
      active=""
    >
      <div className="app-page app-page--wide app-execution-header">
        <button
          type="button"
          className="app-link"
          onClick={() => go({ screen: "artifact", id })}
        >
          ← {title}
        </button>
        <h1>{title}</h1>
        {progress ? <Tag label={progress} tone="blue" /> : null}
        <ChangeNav
          id={id}
          active="execution"
          go={go}
          path={navigation?.path ?? []}
          workLabel={navigation?.workLabel}
          executionLabel={navigation?.executionLabel}
          progress={
            navigation?.pathRules
              ? pathProgress(navigation.pathRules, artifact ?? null, events)
              : []
          }
        />
      </div>
      <ArtifactEvents
        artifact={id}
        onProgress={setProgress}
        onEvents={setEvents}
        beside={
          artifact ? (
            <RerunPanel
              option={latestRerun(artifact)}
              events={events}
              onRestart={onRestart}
            />
          ) : null
        }
      />
      {artifact?.launches?.length ? (
        <div className="app-page">
          <LaunchLinks artifact={artifact} />
        </div>
      ) : null}
      {stopped ? (
        <ResolutionPanel
          run={stopped}
          artifact={id}
          token={session.token}
          api={api}
          resolution={resolution}
          setResolution={setResolution}
          reload={loaded.reload}
        />
      ) : null}
    </Shell>
  );
}

export function ArtifactEvents({
  artifact,
  onProgress,
  onEvents,
  beside = null,
}: {
  artifact: string;
  onProgress?: (status: string | null) => void;
  onEvents?: (events: readonly ArtifactEvent[] | null) => void;
  beside?: ReactNode;
}) {
  const { api, session, cycle } = useStudio();
  const [state, setState] = useState<EventState>(emptyEvents);
  const [status, setStatus] = useState("Loading activity…");
  useEffect(() => {
    const abort = new AbortController();
    setState(emptyEvents);
    setStatus("Loading activity…");
    void followArtifactEvents(
      api,
      session.token,
      artifact,
      abort.signal,
      (state, status) => {
        setState(state);
        setStatus(status);
      },
      () => new Promise<void>((resolve) => setTimeout(resolve, 1000)),
    );
    return () => abort.abort();
  }, [api, session.token, artifact]);
  useEffect(() => {
    onProgress?.(executionProgress(state.events).at(-1)?.status ?? null);
  }, [onProgress, state.events]);
  useEffect(() => {
    onEvents?.(status === "" ? state.events : null);
  }, [onEvents, state.events, status]);

  return (
    <ArtifactEventsView
      state={state}
      status={status}
      labels={
        cycle.resolved?.mode === "cycle"
          ? cycle.resolved.navigation.executionSteps
          : undefined
      }
      heading={
        cycle.resolved?.mode === "cycle"
          ? cycle.resolved.navigation.executionLabel
          : undefined
      }
      beside={beside}
    />
  );
}

function RunCard({
  entry,
  labels,
  beside = null,
}: {
  entry: ExecutionEntry;
  labels: readonly Readonly<{ id: string; label: string }>[];
  beside?: ReactNode;
}) {
  const run = entry.run;
  return (
    <section className="app-execution-grid">
      <div className="cz-card app-execution-main">
        <span className="cz-kicker">Timeline</span>
        <h3 className="cz-card__heading">{run.label}</h3>
        <p className="app-run-ended">{entry.ended}</p>
        {entry.rerunBy !== null ? (
          <p className="app-run-cause">{entry.rerunBy}</p>
        ) : null}
        <Tag
          label={run.status}
          tone={
            run.status.startsWith("Cancelled") ||
            run.status.startsWith("Stopped")
              ? "red"
              : run.status === "Finished"
                ? "green"
                : "blue"
          }
        />
        {run.steps.length > 0 ? (
          <ul className="app-execution-timeline">
            {run.steps.map((step) => (
              <li key={step.name}>
                <strong>
                  {labels.find((entry) => entry.id === step.name)?.label ??
                    step.name}
                </strong>
                <span className="app-row__side">
                  {step.attempt !== null ? (
                    <Tag label={`Attempt ${step.attempt}`} />
                  ) : null}
                  <Tag
                    label={step.status}
                    tone={
                      step.status.startsWith("failed") ||
                      step.status.startsWith("needs")
                        ? "red"
                        : step.status === "done"
                          ? "green"
                          : "blue"
                    }
                  />
                </span>
                {run.events
                  .filter(
                    (event) =>
                      event.type === "execution-step.started" &&
                      event.step === step.name,
                  )
                  .map((event) => {
                    const index = run.events.indexOf(event);
                    const attempt = executionProgress(
                      run.events.slice(0, index + 1),
                    )
                      .find((entry) => entry.id === run.id)
                      ?.steps.find(
                        (entry) => entry.name === step.name,
                      )?.attempt;
                    const end = run.events
                      .slice(index + 1)
                      .find(
                        (entry) =>
                          entry.type === "execution-step.ended" &&
                          entry.step === event.step &&
                          entry.start === event.start,
                      );
                    return (
                      <p className="app-attempt" key={event.position}>
                        <strong>
                          {attempt == null
                            ? "Attempt unknown"
                            : `Attempt ${attempt}`}
                        </strong>{" "}
                        ·{" "}
                        {end
                          ? describeArtifactEvent(end)
                          : step.status === "paused"
                            ? "Paused"
                            : "In progress"}
                      </p>
                    );
                  })}
                {run.events
                  .filter(
                    (event) =>
                      event.type === "execution-step.sent-back" &&
                      (event.from === step.name || event.to === step.name),
                  )
                  .map((event) => (
                    <p className="app-attempt" key={event.position}>
                      {describeArtifactEvent(event)}
                    </p>
                  ))}
              </li>
            ))}
          </ul>
        ) : null}
        {run.events
          .filter(
            (event) =>
              event.type === "execution-rollout.wait-changed" ||
              event.type === "execution-run.stopped" ||
              event.type === "execution-run.resolution-requested" ||
              event.type === "execution-run.resolution-rejected" ||
              event.type === "execution-run.resolved",
          )
          .map((event) => (
            <p key={event.position}>
              {describeArtifactEvent(event)} ·{" "}
              {eventTime(event.time, Date.now())}
            </p>
          ))}
      </div>
      <aside className="app-execution-aside">
        {beside}
        {run.prs.length > 0 ? (
          <div className="cz-card app-pr">
            <h3>Pull request</h3>
            <ul className="app-list">
              {run.prs.map((event) => {
                const url = safeEventUrl(event.url);
                return (
                  <li key={event.position}>
                    <strong>
                      {typeof event.repository === "string"
                        ? event.repository
                        : String(event.service ?? "Repository")}{" "}
                      #{String(event.number ?? "?")}
                    </strong>
                    <p>{describeArtifactEvent(event)}</p>
                    {run.status === "Waiting for review approval" ? (
                      <p>Waiting for review</p>
                    ) : null}
                    {url ? (
                      <a
                        className="cz-button cz-button--primary"
                        href={url}
                        target="_blank"
                        rel="noopener noreferrer"
                      >
                        {new URL(url).hostname === "github.com"
                          ? "Open PR on GitHub ↗"
                          : "Open pull request ↗"}
                      </a>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </div>
        ) : null}
        <div className="cz-card app-pr">
          <h3>After approval</h3>
          <p className={`app-merge app-merge--${entry.merge.kind}`}>
            {entry.merge.text}
          </p>
          {entry.merge.url !== null ? (
            <a
              className="app-link"
              href={entry.merge.url}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open pull request ↗
            </a>
          ) : null}
        </div>
      </aside>
    </section>
  );
}

export function ArtifactEventsView({
  state,
  status,
  now = Date.now(),
  labels = [],
  heading = "Execution and PR",
  beside = null,
}: {
  state: EventState;
  status: string;
  now?: number;
  labels?: readonly Readonly<{ id: string; label: string }>[];
  heading?: string;
  beside?: ReactNode;
}) {
  const entries = executionEntries(state.events);
  const timeline = timelineSections(state.events);
  return (
    <section className="app-page app-page--wide">
      <h2 className="app-section-title">{heading}</h2>
      {entries.length === 0 ? (
        <p className="app-empty">No execution activity yet.</p>
      ) : (
        <div className="app-stack">
          {entries.slice(0, 1).map((entry) => (
            <RunCard
              key={entry.run.key}
              entry={entry}
              labels={labels}
              beside={beside}
            />
          ))}
          {entries.length > 1 ? (
            <div className="app-runs-earlier">
              <h3 className="app-h">Earlier runs</h3>
              {entries.slice(1).map((entry) => (
                <details key={entry.run.key} className="app-run-earlier">
                  <summary>
                    <strong>{entry.run.label}</strong> · {entry.ended}
                  </summary>
                  <RunCard entry={entry} labels={labels} />
                </details>
              ))}
            </div>
          ) : null}
        </div>
      )}
      {status ? <p role="status">{status}</p> : null}
      <details className="app-history">
        <summary>Other activity</summary>
        {state.events.length === 0 ? (
          <p className="app-empty">No activity yet.</p>
        ) : (
          <div className="app-stack">
            {timeline.map((group) => (
              <section className="cz-card" key={group.events[0]?.position}>
                <h3 className="cz-card__heading">{group.label}</h3>
                <ol>
                  {group.events.map((event) => (
                    <li key={event.position}>
                      {describeArtifactEvent(event)}{" "}
                      <small>· {eventTime(event.time, now)}</small>
                    </li>
                  ))}
                </ol>
              </section>
            ))}
          </div>
        )}
      </details>
    </section>
  );
}

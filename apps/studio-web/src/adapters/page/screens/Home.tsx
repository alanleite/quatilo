import {
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import type {
  ApiRefusal,
  Artifact,
  ArtifactEvent,
  ArtifactSummary,
  Flows,
} from "../../../domain/api.ts";
import { isApiRefusal } from "../../../domain/api.ts";
import { eventTime } from "../../../domain/artifact-events.ts";
import {
  allActive,
  summaryName,
  summaryProgress,
  waitingForMe,
} from "../../../domain/artifact-list.ts";
import {
  canStartNew,
  type OpenItem,
  pathProgress,
} from "../../../domain/cycle.ts";
import type { Navigation } from "../../../domain/navigation.ts";
import { refusalText } from "../../../domain/refusal.ts";
import type { Route } from "../../../domain/route.ts";
import { useFollowList } from "../follow-hook.ts";
import { FeedbackMessage } from "../kit/components.tsx";
import { Button, Tag } from "../kit/elements.tsx";
import { PageHeader } from "../kit/layout.tsx";
import { type HomeData, readHome } from "../list.ts";
import { Shell } from "../shell.tsx";
import { startFlow } from "../start.ts";
import { useStudio } from "../studio.tsx";

/** A journey position as the mockups draw it: one segment per flow. */
export function Segments({ index, total }: { index: number; total: number }) {
  return (
    <span
      className="cz-segmented"
      role="img"
      aria-label={`${index} of ${total}`}
    >
      {Array.from({ length: total }, (_, i) => (
        <i
          // biome-ignore lint/suspicious/noArrayIndexKey: one segment per place
          key={i}
          className={`cz-segmented__segment${i < index ? " cz-segmented__segment--on" : ""}`}
        />
      ))}
    </span>
  );
}

function OpenRow({
  item,
  go,
  navigation,
  artifact,
  events,
}: {
  item: OpenItem;
  go: (route: Route) => void;
  navigation: Navigation;
  artifact: Artifact | null;
  events: readonly ArtifactEvent[] | null;
}) {
  const configured = navigation.attention?.find(
    (entry) => entry.flow === item.flow && entry.step === item.step,
  );
  return (
    <button
      type="button"
      className="cz-init-row cz-init-row--interactive"
      onClick={() =>
        go({ screen: "step", flowRun: item.flowRun, step: item.step })
      }
    >
      <span className="cz-init-row__main">
        <span className="app-attention__kind">
          {configured?.label ??
            (item.kind === "Questions"
              ? `${item.stepName} question`
              : item.kind === "Approval"
                ? `${item.stepName} to approve`
                : item.kind === "Retry"
                  ? `${item.stepName} round failed`
                  : "Revision")}
        </span>
        <strong className="cz-init-row__title">{item.title}</strong>
        <span className="cz-init-row__summary">
          {item.flowName} · {item.stepName}
          {item.version === null ? "" : ` · v${item.version}`} ·{" "}
          {eventTime(item.time, Date.now())}
        </span>
        <small>{item.status}</small>
        <PathMarks
          navigation={navigation}
          artifact={artifact}
          events={events}
        />
        <span className="app-attention__action">
          {item.kind === "Retry"
            ? "Ask AI again"
            : (configured?.action ??
              (item.kind === "Questions"
                ? "Answer question"
                : item.kind === "Approval"
                  ? `Read ${item.stepName}`
                  : "View step"))}{" "}
          →
        </span>
      </span>
    </button>
  );
}

/** The path marks of an item, from the full artifact the cycle read and the activity Home read. */
function PathMarks({
  navigation,
  artifact,
  events,
}: {
  navigation: Navigation;
  artifact: Artifact | null;
  events: readonly ArtifactEvent[] | null;
}) {
  if (!navigation.pathRules) return null;
  return (
    <span className="app-card-path">
      {pathProgress(navigation.pathRules, artifact, events).map((entry) => (
        <span
          key={entry.label}
          className={`app-path-state app-path-state--${entry.state}`}
          title={`${entry.label}: ${entry.state}`}
        >
          {entry.state === "done"
            ? "✓"
            : entry.state === "blocked"
              ? "×"
              : entry.state === "current"
                ? "●"
                : entry.state === "waiting"
                  ? "○"
                  : "–"}
          <span className="app-visually-hidden">
            {entry.label}: {entry.state}
          </span>{" "}
        </span>
      ))}
    </span>
  );
}

/** Home's greeting and actions, the same with or without the stopped executions filter. */
export function HomeHeader({
  username,
  newLabel,
  starting = false,
  onNew,
  go,
  refresh,
}: {
  username: string;
  newLabel?: string;
  starting?: boolean;
  onNew?: () => void;
  go: (route: Route) => void;
  refresh?: () => void;
}) {
  return (
    <PageHeader
      eyebrow="Studio"
      title={`Hello, ${username}`}
      intro="What needs your attention and what is moving forward."
      actions={
        <>
          <Button
            disabled={starting}
            onClick={onNew ?? (() => go({ screen: "artifacts" }))}
          >
            {newLabel ?? "New artifact"}
          </Button>
          {refresh ? (
            <button type="button" className="app-link" onClick={refresh}>
              Refresh
            </button>
          ) : null}
        </>
      }
    />
  );
}

export function HomeView({
  navigation,
  flows,
  username,
  data,
  nameOf,
  full = () => null,
  go,
  refusal = null,
  refresh,
  problems = [],
  onNew,
  starting = false,
  filters = null,
  stopped = null,
}: {
  navigation: Navigation;
  flows: Flows;
  username: string;
  /** Null while Home reads. */
  data: HomeData | null;
  nameOf: (summary: ArtifactSummary) => string;
  /** The full artifact the cycle's screens read, for path marks, when known. */
  full?: (id: string) => Artifact | null;
  go: (route: Route) => void;
  /** Why the last read failed; what shows is from before it. */
  refusal?: string | null;
  refresh?: () => void;
  problems?: readonly string[];
  onNew?: () => void;
  starting?: boolean;
  /** Home's filter bar, under the header. */
  filters?: ReactNode;
  /** The stopped executions view, in place of Home's sections when the filter is on. */
  stopped?: ReactNode;
}) {
  const open =
    data === null
      ? null
      : waitingForMe(navigation, username, data.waiting, data.reads, nameOf);
  const progress =
    data === null ? [] : summaryProgress(data.active, data.activity);
  const review = progress.filter((item) => item.waiting);
  const moving = progress.filter((item) => item.moving);
  const actionable: readonly OpenItem[] = open?.items ?? [];
  const pending = data?.resolvable ?? [];
  const pendingLaunches = data?.launchDecisions ?? [];
  const nameById = (id: string) => {
    const known =
      data?.waiting.find((a) => a.id === id) ??
      data?.active.find((a) => a.id === id);
    return known ? nameOf(known) : id.slice(0, 8);
  };
  const eventsOf = (id: string) =>
    data?.activity.find((a) => a.artifact === id)?.events ?? null;
  return (
    <div className="app-page app-page--wide">
      <HomeHeader
        username={username}
        newLabel={navigation.primaryAction?.label}
        starting={starting}
        onNew={onNew}
        go={go}
        refresh={refresh}
      />
      {filters}
      {refusal ? (
        <div className="app-notice">
          <FeedbackMessage title="Not read" text={refusal} />
        </div>
      ) : null}
      {stopped ?? (
        <>
          {problems.length > 0 ? (
            <div className="app-notice">
              <FeedbackMessage
                title="Workspace navigation does not match"
                text={problems.join("; ")}
              />
            </div>
          ) : null}
          <section className="cz-init-group">
            <div className="cz-init-group__header">
              <span className="cz-init-group__head">
                <h2 className="cz-init-group__title">Waiting for you</h2>
                {open ? (
                  <span className="cz-init-group__count">
                    {actionable.length +
                      review.length +
                      pending.length +
                      pendingLaunches.length}
                  </span>
                ) : null}
                <span className="cz-init-group__note">
                  Decisions that unblock work
                </span>
              </span>
            </div>
            <div className="app-attention">
              {open === null ? (
                <p>Reading what waits for you…</p>
              ) : actionable.length === 0 &&
                review.length === 0 &&
                pending.length === 0 &&
                pendingLaunches.length === 0 &&
                open.unread === 0 &&
                !progress.some((item) => item.unread) ? (
                <p className="app-empty">Nothing is waiting for you.</p>
              ) : (
                actionable.map((item) => (
                  <OpenRow
                    key={`${item.flowRun}/${item.step}`}
                    item={item}
                    go={go}
                    navigation={navigation}
                    artifact={full(item.artifact)}
                    events={eventsOf(item.artifact)}
                  />
                ))
              )}
              {pendingLaunches.map(({ artifact, launch }) => (
                <button
                  type="button"
                  className="cz-init-row cz-init-row--interactive"
                  key={launch.launch}
                  onClick={() =>
                    go({
                      screen: "launch",
                      id: artifact,
                      launch: launch.launch,
                    })
                  }
                >
                  <span className="cz-init-row__main">
                    <span className="app-attention__kind">
                      Launch needs attention
                    </span>
                    <strong>{launch.area ?? "Launch"}</strong>
                    <span>{launch.pending?.reason}</span>
                    <span className="app-attention__action">View launch →</span>
                  </span>
                </button>
              ))}
              {pending.map(({ artifact, run }) => (
                <button
                  type="button"
                  className="cz-init-row cz-init-row--interactive"
                  key={`pending-${run.id}`}
                  onClick={() => go({ screen: "execution", id: artifact })}
                >
                  <span className="cz-init-row__main">
                    <span className="app-attention__kind">
                      Execution needs attention
                    </span>
                    <strong>{nameById(artifact)}</strong>
                    <span>
                      {run.reason ??
                        run.kind ??
                        "Merge outcome needs attention."}
                    </span>
                    <span className="app-attention__action">
                      View execution →
                    </span>
                  </span>
                </button>
              ))}
              {review.map(({ summary, time }) => (
                <button
                  type="button"
                  className="cz-init-row cz-init-row--interactive"
                  key={`review-${summary.id}`}
                  onClick={() => go({ screen: "execution", id: summary.id })}
                >
                  <span className="cz-init-row__main">
                    <span className="app-attention__kind">
                      {navigation.reviewLabel ?? "Review"}
                    </span>
                    <strong>{nameOf(summary)}</strong>
                    <span>Waiting for review</span>
                    <small>{eventTime(time, Date.now())}</small>
                    <PathMarks
                      navigation={navigation}
                      artifact={full(summary.id)}
                      events={eventsOf(summary.id)}
                    />
                    <span className="app-attention__action">
                      {navigation.reviewAction ?? "View execution"} →
                    </span>
                  </span>
                </button>
              ))}
            </div>
            {progress.some((item) => item.unread) ? (
              <p role="status">Some execution activity could not be read.</p>
            ) : null}
            {open !== null && open.unread > 0 ? (
              <p className="app-note">
                {open.unread === 1
                  ? "1 open step could not be read."
                  : `${open.unread} open steps could not be read.`}
              </p>
            ) : null}
            {data?.moreWaiting ? (
              <p className="app-note">
                More work waits for you than Home shows.{" "}
                <button
                  type="button"
                  className="app-link"
                  onClick={() =>
                    go({
                      screen: "artifacts",
                      filters: { ...allActive, needsMe: true },
                    })
                  }
                >
                  See all of it
                </button>
              </p>
            ) : null}
          </section>
          <section className="cz-init-group">
            <h2 className="cz-init-group__title">Moving forward</h2>
            {moving.length === 0 ? (
              <p className="app-empty">
                {data === null
                  ? "Reading ongoing work…"
                  : "No ongoing work is known."}
              </p>
            ) : (
              <div className="app-moving">
                {moving.map(({ summary, status, time }) => (
                  <button
                    type="button"
                    className="cz-init-row cz-init-row--interactive"
                    key={summary.id}
                    onClick={() => go({ screen: "artifact", id: summary.id })}
                  >
                    <span className="cz-init-row__main">
                      <strong>{nameOf(summary)}</strong>
                    </span>
                    <span className="cz-init-row__stage">
                      <Tag label={status} tone="blue" />
                      <small>{eventTime(time, Date.now())}</small>
                    </span>
                  </button>
                ))}
              </div>
            )}
            {data?.moreActive ? (
              <p className="app-note">
                Home reads the newest active artifacts; older ones are in{" "}
                <button
                  type="button"
                  className="app-link"
                  onClick={() => go({ screen: "artifacts" })}
                >
                  All artifacts
                </button>
                .
              </p>
            ) : null}
          </section>
          {navigation.journey.length > 0 ? (
            <section className="cz-init-group">
              <h2 className="cz-init-group__title">
                {navigation.pathLabel ?? "The path of work"}
              </h2>
              <div className="cz-card app-path">
                {(
                  navigation.path ??
                  navigation.journey.map(
                    (id) =>
                      flows.flows.find((flow) => flow.id === id)?.name ?? id,
                  )
                ).map((label, index) => (
                  <span key={label}>
                    {index > 0 ? " → " : ""}
                    {label}
                  </span>
                ))}
              </div>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}

/** The active artifacts with an unresolved stopped execution, and why each stopped. */
export function StoppedView({
  stopped,
  nameOf,
  go,
  refusal = null,
  refresh,
}: {
  /** Null while Home reads. */
  stopped: readonly ArtifactSummary[] | null;
  nameOf: (summary: ArtifactSummary) => string;
  go: (route: Route) => void;
  refusal?: string | null;
  refresh?: () => void;
}) {
  return (
    <section className="cz-init-group">
      <h2 className="cz-init-group__title">Stopped executions</h2>
      {refusal ? (
        <div className="app-notice">
          <FeedbackMessage title="Not read" text={refusal} />
          {refresh ? (
            <button type="button" className="app-link" onClick={refresh}>
              Refresh
            </button>
          ) : null}
        </div>
      ) : null}
      {stopped === null ? (
        refusal ? null : (
          <p>Reading stopped executions…</p>
        )
      ) : stopped.length === 0 ? (
        <p>No stopped executions.</p>
      ) : (
        stopped.map((summary) => (
          <button
            key={summary.id}
            type="button"
            className="cz-init-row cz-init-row--interactive"
            onClick={() => go({ screen: "execution", id: summary.id })}
          >
            <span className="cz-init-row__main">
              <span className="app-attention__kind">
                Execution needs attention
              </span>
              <strong>{nameOf(summary)}</strong>
              <span>
                {(summary.stoppedExecutions ?? [])
                  .map((run) => run.reason || run.kind)
                  .join("; ")}
              </span>
              <span className="app-attention__action">View execution →</span>
            </span>
          </button>
        ))
      )}
    </section>
  );
}

/** Home's filters, in the artifacts list's filter bar style. */
export function HomeFilters({
  onlyStopped,
  onChange,
}: {
  onlyStopped: boolean;
  onChange: (onlyStopped: boolean) => void;
}) {
  return (
    <fieldset className="app-filters" aria-label="Filters">
      <label className="app-filters__choice">
        <input
          type="checkbox"
          checked={onlyStopped}
          onChange={(event) => onChange(event.currentTarget.checked)}
        />
        Stopped executions
      </label>
    </fieldset>
  );
}

export function HomeScreen() {
  const { api, session, go, cycle } = useStudio();
  const [data, setData] = useState<HomeData | null>(null);
  const [readRefusal, setReadRefusal] = useState<ApiRefusal | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [onlyStopped, setOnlyStopped] = useState(false);
  const asked = useRef(0);
  const reloadCycle = cycle.reload;
  const read = useCallback(() => {
    asked.current += 1;
    const mine = asked.current;
    void readHome(api, session.token).then((answer) => {
      if (mine !== asked.current) return;
      if (isApiRefusal(answer)) setReadRefusal(answer);
      else {
        setData(answer);
        setReadRefusal(null);
      }
    });
  }, [api, session.token]);
  useEffect(() => {
    read();
    reloadCycle();
  }, [read, reloadCycle]);
  useFollowList(read);
  const resolved = cycle.resolved;
  const navigation =
    resolved?.mode === "cycle"
      ? resolved.navigation
      : {
          primaryAction: null,
          title: null,
          journey: [],
          stages: [],
          meters: [],
        };
  const full = (id: string) =>
    cycle.artifacts?.find((artifact) => artifact.id === id) ?? null;
  const nameOf = (summary: ArtifactSummary) => {
    const known = full(summary.id);
    return summaryName(summary, known === null ? null : cycle.title(known));
  };
  const refusal = readRefusal ?? cycle.refusal;
  const refresh = () => {
    read();
    reloadCycle();
  };
  const onNew =
    navigation.primaryAction &&
    cycle.flows &&
    canStartNew(cycle.flows, navigation.primaryAction)
      ? () => {
          const flow = navigation.primaryAction?.flow;
          if (!flow) return;
          setStarting(true);
          setStartError(null);
          void startFlow(api, session.token, flow, null).then((answer) => {
            setStarting(false);
            if ("kind" in answer) setStartError(refusalText(answer));
            else go(answer);
          });
        }
      : undefined;
  const filters = (
    <HomeFilters onlyStopped={onlyStopped} onChange={setOnlyStopped} />
  );
  const stopped = onlyStopped ? (
    <StoppedView
      stopped={data?.stopped ?? null}
      nameOf={nameOf}
      go={go}
      refusal={refusal ? refusalText(refusal) : null}
      refresh={refresh}
    />
  ) : null;
  return (
    <Shell crumbs={[{ label: "Home" }]} active="home">
      {resolved === null || cycle.flows === null ? (
        <div className="app-page app-page--wide">
          <HomeHeader
            username={session.username}
            newLabel={navigation.primaryAction?.label}
            starting={starting}
            onNew={onNew}
            go={go}
            refresh={refresh}
          />
          {filters}
          {stopped ?? (
            <p className="app-notice">
              {cycle.refusal
                ? refusalText(cycle.refusal)
                : "Loading the flows…"}
            </p>
          )}
        </div>
      ) : (
        <HomeView
          filters={filters}
          stopped={stopped}
          navigation={navigation}
          flows={cycle.flows}
          username={session.username}
          data={data}
          nameOf={nameOf}
          full={full}
          refresh={refresh}
          problems={resolved.mode === "generic" ? resolved.problems : []}
          starting={starting}
          onNew={onNew}
          go={go}
          refusal={
            startError ??
            (refusal && !onlyStopped ? refusalText(refusal) : null)
          }
        />
      )}
    </Shell>
  );
}

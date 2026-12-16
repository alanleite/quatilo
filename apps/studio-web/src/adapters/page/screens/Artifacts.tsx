// The artifacts list on Studio's versioned list (specs/070-studio-web-parity):
// starting a flow on a new artifact, filters kept in the address, pages with
// "Load more", Unarchive on archived rows, and the collection stream.
import { useCallback, useEffect, useRef, useState } from "react";
import type { ArtifactSummary, Flows } from "../../../domain/api.ts";
import { isApiRefusal } from "../../../domain/api.ts";
import {
  archiveChoices,
  changedWindows,
  type ListFilters,
  onListSignal,
  summaryName,
  summaryRow,
  withFlow,
} from "../../../domain/artifact-list.ts";
import {
  chosenFlow,
  moment,
  type StartOptions,
  startOptions,
} from "../../../domain/artifacts.ts";
import { archiveRefusalText, refusalText } from "../../../domain/refusal.ts";
import type { Route } from "../../../domain/route.ts";
import { useFollowList } from "../follow-hook.ts";
import { FeedbackMessage } from "../kit/components.tsx";
import { Button, Tag } from "../kit/elements.tsx";
import { PageHeader } from "../kit/layout.tsx";
import {
  firstPage,
  type ListState,
  listStart,
  nextPage,
  settle,
} from "../list.ts";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { useLoad } from "./load.ts";

export function StartFlow({
  options,
  busy,
  onStart,
  title,
}: {
  options: StartOptions;
  busy: boolean;
  onStart: (flow: string) => void;
  title: string;
}) {
  const [chosen, setChosen] = useState<string | null>(null);
  const flow = chosenFlow(options, chosen);
  return (
    <section className="cz-card">
      <h2 className="cz-card__heading">{title}</h2>
      {options.reason ? <p>{options.reason}</p> : null}
      {options.flows.length > 0 ? (
        <div className="app-choice" role="radiogroup" aria-label="Flow">
          {options.flows.map((f) => (
            <label key={f.id}>
              <input
                type="radio"
                name="flow"
                value={f.id}
                checked={flow === f.id}
                onChange={() => setChosen(f.id)}
              />
              <span>
                {f.name} <small>({f.steps.length} steps)</small>
              </span>
            </label>
          ))}
        </div>
      ) : null}
      {options.flows.length > 0 ? (
        <div className="app-actions">
          <Button
            disabled={busy || flow === null}
            onClick={() => flow && onStart(flow)}
          >
            Start
          </Button>
        </div>
      ) : null}
      {options.note ? <p className="app-note">{options.note}</p> : null}
      {options.blocked.length > 0 ? (
        <div className="app-blocked">
          <p>Flows that cannot start here now:</p>
          <ul className="app-problems">
            {options.blocked.map((b) => (
              <li key={b.id}>
                <strong>{b.name}</strong>: {b.why}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {options.refused.length > 0 ? (
        <div className="app-notice">
          <p>Flows the workspace holds that Studio refused:</p>
          <ul className="app-problems">
            {options.refused.map((r) => (
              <li key={r.file}>
                <code>{r.file}</code>: {r.problems.join("; ")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** The filters above the list; each change is a new address. */
export function ListFiltersBar({
  flows,
  filters,
  onChange,
}: {
  flows: Flows | null;
  filters: ListFilters;
  onChange: (filters: ListFilters) => void;
}) {
  const flow = flows?.flows.find((f) => f.id === filters.flow) ?? null;
  return (
    <fieldset className="app-filters" aria-label="Filters">
      <span className="app-filters__field">
        Show
        <span
          className="app-filters__group"
          role="radiogroup"
          aria-label="Archive"
        >
          {archiveChoices.map((choice) => (
            <label key={choice.id} className="app-filters__choice">
              <input
                type="radio"
                name="archive"
                value={choice.id}
                checked={filters.archive === choice.id}
                onChange={() => onChange({ ...filters, archive: choice.id })}
              />
              {choice.label}
            </label>
          ))}
        </span>
      </span>
      <label className="app-filters__field">
        Flow
        <select
          className="app-select"
          value={filters.flow ?? ""}
          onChange={(event) =>
            onChange(withFlow(filters, event.currentTarget.value || null))
          }
        >
          <option value="">Any flow</option>
          {filters.flow !== null && flow === null ? (
            <option value={filters.flow}>{filters.flow}</option>
          ) : null}
          {(flows?.flows ?? []).map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
      </label>
      <label className="app-filters__field">
        Step
        <select
          className="app-select"
          value={filters.step ?? ""}
          disabled={filters.flow === null}
          onChange={(event) =>
            onChange({ ...filters, step: event.currentTarget.value || null })
          }
        >
          <option value="">
            {filters.flow === null ? "Choose a flow first" : "Any step"}
          </option>
          {filters.step !== null &&
          !flow?.steps.some((s) => s.id === filters.step) ? (
            <option value={filters.step}>{filters.step}</option>
          ) : null}
          {(flow?.steps ?? []).map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </label>
      <label className="app-filters__field">
        Changed since
        <select
          className="app-select"
          value={filters.changed}
          onChange={(event) =>
            onChange({
              ...filters,
              changed: event.currentTarget.value as ListFilters["changed"],
            })
          }
        >
          {changedWindows.map((w) => (
            <option key={w.id} value={w.id}>
              {w.label}
            </option>
          ))}
        </select>
      </label>
      <label className="app-filters__choice">
        <input
          type="checkbox"
          checked={filters.needsMe}
          onChange={(event) =>
            onChange({ ...filters, needsMe: event.currentTarget.checked })
          }
        />
        Needs me
      </label>
      <label className="app-filters__choice">
        <input
          type="checkbox"
          checked={filters.stopped}
          onChange={(event) =>
            onChange({ ...filters, stopped: event.currentTarget.checked })
          }
        />
        Stopped executions
      </label>
    </fieldset>
  );
}

export function ArtifactsView({
  flows,
  list,
  busy,
  error,
  onStart,
  onFilters,
  onMore,
  onRefresh,
  onUnarchive,
  go,
  problems = [],
  nameOf = (summary) => summaryName(summary, null),
}: {
  flows: Flows | null;
  list: ListState;
  busy: boolean;
  error: string | null;
  onStart: (flow: string) => void;
  onFilters: (filters: ListFilters) => void;
  onMore: () => void;
  onRefresh: () => void;
  onUnarchive: (id: string) => void;
  go: (route: Route) => void;
  /** Why the navigation file does not match the workspace, when it does not. */
  problems?: readonly string[];
  nameOf?: (summary: ArtifactSummary) => string;
}) {
  const rows = list.rows?.map((a) => summaryRow(a, nameOf(a))) ?? null;
  const filtered =
    list.filters.flow !== null ||
    list.filters.needsMe ||
    list.filters.stopped ||
    list.filters.changed !== "any";
  return (
    <div className="app-page">
      <PageHeader
        eyebrow="Studio"
        title={
          list.filters.archive === "archived"
            ? "Archived artifacts"
            : "Artifacts"
        }
        intro={
          list.filters.archive === "archived"
            ? "Artifacts someone archived. They keep every version, file, comment and approval; choose Unarchive on one to bring it back."
            : "Every piece of work and where it stands. Start a flow on a new artifact here, or open an artifact to start one on it."
        }
      />
      {problems.length > 0 ? (
        <div className="app-notice app-mismatch">
          <p>
            The app's navigation file does not match this workspace, so it lists
            every artifact:
          </p>
          <ul className="app-problems">
            {problems.map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
        </div>
      ) : null}
      {error ? (
        <div className="app-notice">
          <FeedbackMessage title="Not done" text={error} />
        </div>
      ) : null}
      <div className="app-stack">
        {list.filters.archive === "archived" ? null : flows === null ? (
          <p>Loading the flows…</p>
        ) : (
          <StartFlow
            title="Start a flow on a new artifact"
            options={startOptions(flows, null)}
            busy={busy}
            onStart={onStart}
          />
        )}
        <section>
          <h2 className="app-section-title">
            {list.filters.archive === "archived"
              ? "Archived"
              : list.filters.archive === "all"
                ? "All artifacts, archived too"
                : "Artifacts"}
          </h2>
          <ListFiltersBar
            flows={flows}
            filters={list.filters}
            onChange={onFilters}
          />
          {list.refusal ? (
            <div className="app-notice">
              <FeedbackMessage
                title="The list could not be read"
                text={refusalText(list.refusal)}
              />
            </div>
          ) : null}
          {list.changed ? (
            <p className="app-notice app-list-changed" role="status">
              The list changed since you read it.{" "}
              <Button variant="secondary" onClick={onRefresh}>
                Refresh
              </Button>
            </p>
          ) : null}
          {rows === null ? (
            list.refusal === null ? (
              <p>Loading…</p>
            ) : (
              <div className="app-actions">
                <Button variant="secondary" onClick={onRefresh}>
                  Try again
                </Button>
              </div>
            )
          ) : rows.length === 0 ? (
            <p className="app-empty">
              {list.cursor !== null
                ? "Nothing matched yet; Studio has more to look through."
                : filtered || list.filters.archive !== "active"
                  ? "No artifact matches these filters."
                  : "No artifact yet."}
            </p>
          ) : (
            <ul className="app-list">
              {rows.map((row) => (
                <li key={row.id} className="app-row">
                  <div>
                    <h3>{row.name}</h3>
                    {row.tags.length > 0 ? (
                      <p className="app-tags">
                        {row.tags.map((tag) => (
                          <Tag key={tag} tone="blue" label={tag} />
                        ))}
                      </p>
                    ) : null}
                    <small>
                      By {row.createdBy} · {moment(row.createdAt)} UTC · changed{" "}
                      {moment(row.updatedAt)} UTC
                    </small>
                    {row.archived ? (
                      <small className="app-row__archived">
                        Archived
                        {row.archived.by ? ` by ${row.archived.by}` : ""}
                        {row.archived.at
                          ? ` · ${moment(row.archived.at)} UTC`
                          : ""}
                      </small>
                    ) : null}
                  </div>
                  <div className="app-row__side">
                    {row.archived ? (
                      <Tag tone="neutral" label="Archived" />
                    ) : null}
                    <Tag tone={row.tone} label={row.status} />
                    {row.archived ? (
                      <Button
                        variant="secondary"
                        disabled={busy}
                        onClick={() => onUnarchive(row.id)}
                      >
                        Unarchive
                      </Button>
                    ) : row.open ? (
                      <Button
                        variant="secondary"
                        onClick={() =>
                          row.open &&
                          go({
                            screen: "step",
                            flowRun: row.open.flowRun,
                            step: row.open.step,
                          })
                        }
                      >
                        Open step
                      </Button>
                    ) : null}
                    <Button
                      variant="quiet"
                      onClick={() => go({ screen: "artifact", id: row.id })}
                    >
                      Details
                    </Button>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {list.cursor !== null && rows !== null ? (
            <div className="app-actions">
              <Button variant="secondary" disabled={busy} onClick={onMore}>
                Load more
              </Button>
            </div>
          ) : null}
          {list.filters.archive === "active" ? (
            <p className="app-archived-link">
              <Button
                variant="quiet"
                onClick={() =>
                  go({
                    screen: "artifacts",
                    filters: { ...list.filters, archive: "archived" },
                  })
                }
              >
                Archived artifacts
              </Button>
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}

/** The list's state for its filters: the first page, Load more, and the collection stream. */
function useArtifactList(filters: ListFilters) {
  const { api, session, now } = useStudio();
  const [list, setList] = useState<ListState>(() => listStart(filters));
  const latest = useRef(list);
  latest.current = list;
  const asked = useRef(0);
  const signals = useRef(0);
  const covered = useRef(0);
  const key = JSON.stringify(filters);
  const apply = useCallback(
    (
      kind: "first" | "more",
      read: (state: ListState) => Promise<ListState>,
    ) => {
      asked.current += 1;
      const mine = asked.current;
      const startedAt = signals.current;
      void read(latest.current).then((next) => {
        if (mine !== asked.current) return;
        const settled = settle(next, kind, startedAt, {
          signals: signals.current,
          covered: covered.current,
        });
        covered.current = settled.covered;
        latest.current = settled.state;
        setList(settled.state);
      });
    },
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new address starts a new list
  useEffect(() => {
    const start = listStart(JSON.parse(key) as ListFilters);
    latest.current = start;
    covered.current = signals.current;
    setList(start);
    apply("first", (state) => firstPage(api, session.token, state, now()));
  }, [key, api, session.token, apply]);
  const refresh = useCallback(
    () =>
      apply("first", (state) => firstPage(api, session.token, state, now())),
    [api, session.token, apply, now],
  );
  useFollowList(() => {
    signals.current += 1;
    if (onListSignal(latest.current.pages) === "read") refresh();
    else setList((state) => ({ ...state, changed: true }));
  });
  return {
    list,
    refresh,
    more: () =>
      apply("more", (state) => nextPage(api, session.token, state, now())),
  };
}

export function ArtifactsScreen({
  filters,
  problems = [],
}: {
  filters: ListFilters;
  problems?: readonly string[];
}) {
  const { api, session, go, cycle } = useStudio();
  const flows = useLoad(() => api.flows(session.token), "flows");
  const { list, refresh, more } = useArtifactList(filters);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const nameOf = (summary: ArtifactSummary) => {
    const known = cycle.artifacts?.find((a) => a.id === summary.id);
    return summaryName(summary, known ? cycle.title(known) : null);
  };
  return (
    <Shell
      crumbs={
        filters.archive === "archived"
          ? [
              { label: "Artifacts", route: { screen: "artifacts" } },
              { label: "Archived artifacts" },
            ]
          : [{ label: "Artifacts" }]
      }
      active="artifacts"
    >
      <ArtifactsView
        problems={problems}
        nameOf={nameOf}
        flows={flows.data}
        list={list}
        busy={busy}
        error={error ?? (flows.refusal ? refusalText(flows.refusal) : null)}
        go={go}
        onFilters={(next) => go({ screen: "artifacts", filters: next })}
        onMore={more}
        onRefresh={refresh}
        onUnarchive={(id) => {
          setBusy(true);
          setError(null);
          void api.unarchiveArtifact(session.token, id).then((answer) => {
            setBusy(false);
            if (isApiRefusal(answer)) setError(archiveRefusalText(answer));
            refresh();
          });
        }}
        onStart={(flow) => {
          setBusy(true);
          setError(null);
          void api
            .startFlowRun(session.token, flow, null)
            .then(async (started) => {
              setBusy(false);
              if (isApiRefusal(started)) {
                setError(refusalText(started));
                return;
              }
              const artifact = await api.artifact(
                session.token,
                started.artifact,
              );
              const first = isApiRefusal(artifact)
                ? undefined
                : artifact.flowRuns.find((r) => r.id === started.flowRun)
                    ?.steps[0];
              if (first)
                go({
                  screen: "step",
                  flowRun: started.flowRun,
                  step: first.id,
                });
              else go({ screen: "artifact", id: started.artifact });
            });
        }}
      />
    </Shell>
  );
}

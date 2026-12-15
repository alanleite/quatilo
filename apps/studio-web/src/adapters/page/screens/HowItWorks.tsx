// How it works: the workspace's flows with what each requires and its steps'
// rules, the flows Studio refused, the catalog, and how the navigation file
// arranges them, or why it does not match.
import { Fragment } from "react";
import type { Catalog, Flows } from "../../../domain/api.ts";
import { catalogRows, flowRows } from "../../../domain/cycle.ts";
import type { Resolved } from "../../../domain/navigation.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { Tag } from "../kit/elements.tsx";
import { PageHeader } from "../kit/layout.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { useLoad } from "./load.ts";

export function HowItWorksView({
  flows,
  catalog,
  resolved,
  catalogRefusal = null,
}: {
  flows: Flows;
  catalog: Catalog | null;
  resolved: Resolved;
  /** Why the catalog could not be read, when it could not. */
  catalogRefusal?: string | null;
}) {
  const navigation = resolved.mode === "cycle" ? resolved.navigation : null;
  const rows = flowRows(flows, navigation);
  const journey = rows.filter((r) => r.place !== null);
  const others = rows.filter((r) => r.place === null);
  return (
    <div className="app-page app-page--wide">
      <PageHeader
        eyebrow="Behind the screens"
        title="How it works: everything is configuration"
        intro="The app has no process of its own. It shows the artifacts and flows the workspace declares, arranged by the app's navigation file."
      />
      <h2 className="app-h">
        Flows<small>each runs once on an artifact and may require others</small>
      </h2>
      {journey.length > 0 ? (
        <div className="app-flowmap">
          {journey.map((r, i) => (
            <Fragment key={r.id}>
              {i > 0 ? <i aria-hidden="true">→</i> : null}
              <span>
                <code>{r.id}</code> {r.name}
              </span>
            </Fragment>
          ))}
          {others.map((r) => (
            <span key={r.id} className="app-flowmap__other">
              <code>{r.id}</code> {r.name}
              {r.requires.length === 0 ? " · requires nothing" : ""}
            </span>
          ))}
        </div>
      ) : null}
      <div className="app-table">
        <table>
          <thead>
            <tr>
              <th>Flow</th>
              <th>Requires</th>
              <th>Steps</th>
              <th>Stage</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>
                  <code>{r.id}</code> {r.name}
                  <small>version {r.version}</small>
                </td>
                <td>{r.requires.length === 0 ? "—" : r.requires.join(", ")}</td>
                <td>
                  <ul className="app-steps">
                    {r.steps.map((s) => (
                      <li key={s.id}>
                        <strong>{s.name}</strong> <code>{s.id}</code>
                        <small>
                          {s.kind} · {s.rule}
                        </small>
                      </li>
                    ))}
                  </ul>
                </td>
                <td>
                  {r.stage ?? "—"}
                  {r.hiddenStart ? (
                    <small>
                      Its start button is hidden: Studio never starts a flow
                      that requires others on a new artifact.
                    </small>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {flows.refused.length > 0 ? (
        <div className="app-notice">
          <p>Flows the workspace holds that Studio refused:</p>
          <ul className="app-problems">
            {flows.refused.map((r) => (
              <li key={r.file}>
                <code>{r.file}</code>: {r.problems.join("; ")}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      <div className="app-two">
        <section className="cz-card">
          <span className="cz-kicker">catalog.yaml</span>
          <h2 className="cz-card__heading">The field catalog</h2>
          {catalog === null ? (
            <p>{catalogRefusal ?? "Loading the catalog…"}</p>
          ) : (
            <div className="app-table">
              <table>
                <thead>
                  <tr>
                    <th>Component</th>
                    <th>What it is for</th>
                    <th>Props</th>
                  </tr>
                </thead>
                <tbody>
                  {catalogRows(catalog).map((c) => (
                    <tr key={c.name}>
                      <td>
                        <code>{c.name}</code>
                      </td>
                      <td>{c.description}</td>
                      <td>{c.props || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
        <section className="cz-card">
          <span className="cz-kicker">The app's navigation file</span>
          <h2 className="cz-card__heading">Stages</h2>
          {navigation === null ? (
            <>
              <p>
                <Tag tone="amber" label="Does not match" /> The app shows every
                artifact in one list, because the navigation file does not match
                this workspace:
              </p>
              <ul className="app-problems">
                {(resolved.mode === "generic" ? resolved.problems : []).map(
                  (p) => (
                    <li key={p}>{p}</li>
                  ),
                )}
              </ul>
            </>
          ) : (
            <ul className="app-steps">
              {navigation.stages.map((stage) => (
                <li key={stage.id}>
                  <strong>{stage.label}</strong>
                  <small>
                    {stage.coming !== null
                      ? `Coming: ${stage.coming}`
                      : [
                          stage.board.length > 0
                            ? `Board: ${stage.board.map((b) => `${b.flow}.${b.step}`).join(", ")}`
                            : null,
                          ...stage.sections.map(
                            (s) => `${s.label}: ${s.flows.join(", ")}`,
                          ),
                        ]
                          .filter((t) => t !== null)
                          .join(" · ")}
                  </small>
                </li>
              ))}
            </ul>
          )}
          <p className="app-note">
            People and roles, listeners, executions and services are not shown:
            the Studio API does not answer them.
          </p>
        </section>
      </div>
    </div>
  );
}

export function HowItWorksScreen() {
  const { api, session, cycle } = useStudio();
  const catalog = useLoad(() => api.catalog(session.token), "catalog");
  return (
    <Shell
      crumbs={[{ label: "Behind the screens" }, { label: "How it works" }]}
      active="how-it-works"
    >
      {cycle.flows === null || cycle.resolved === null ? (
        <p className="app-page">
          {cycle.refusal ? refusalText(cycle.refusal) : "Loading the flows…"}
        </p>
      ) : (
        <HowItWorksView
          flows={cycle.flows}
          catalog={catalog.data}
          resolved={cycle.resolved}
          catalogRefusal={catalog.refusal ? refusalText(catalog.refusal) : null}
        />
      )}
    </Shell>
  );
}

import { useState } from "react";
import {
  type Artifact,
  isApiRefusal,
  type LaunchChoice,
  type LaunchView,
} from "../../../domain/api.ts";
import { moment } from "../../../domain/artifacts.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { formatRoute } from "../../../domain/route.ts";
import { useFollow } from "../follow-hook.ts";
import { Field } from "../kit/components.tsx";
import { Button } from "../kit/elements.tsx";
import { PageHeader } from "../kit/layout.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { useLoad } from "./load.ts";

const stageLabel: Readonly<Record<LaunchView["stage"], string>> = {
  queued: "Queued",
  starting: "Starting",
  observing: "Observing",
  held: "Needs attention",
  "awaiting-comparison": "Waiting for a comparison decision",
  promoting: "Promotion in progress",
  promoted: "Treatment promoted",
  protecting: "Applying protection",
  protected: "Exposure disabled",
};
const actionLabel: Readonly<Record<LaunchChoice, string>> = {
  recheck: "Request a new check",
  disable: "Disable launch",
  promote: "Promote treatment to 100%",
  "service-reversal": "Record manual deployment reversal decision",
};
const effectLabel: Readonly<Record<string, string>> = {
  configure: "Configure experiment",
  target: "Target treatment flag",
  promote: "Promote treatment flag",
  disable: "Turn flag off",
  end: "End experiment",
  alert: "Send alert",
};

export function LaunchLinks({ artifact }: { artifact: Artifact }) {
  if (!artifact.launches?.length) return null;
  return (
    <section className="cz-card" aria-label="Launches">
      <h2>Launches</h2>
      <ul>
        {artifact.launches.map((launch) => (
          <li key={launch.launch}>
            <a
              href={formatRoute({
                screen: "launch",
                id: artifact.id,
                launch: launch.launch,
              })}
            >
              {launch.area ?? "Launch"} · {stageLabel[launch.stage]}
            </a>
            {launch.pending ? ` — ${launch.pending.reason}` : null}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function LaunchDetails({
  launch,
  onDecide,
}: Readonly<{
  launch: LaunchView;
  onDecide?: (
    request: string,
    action: LaunchChoice,
    note: string,
  ) => Promise<string | null>;
}>) {
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const pending = launch.pending;
  const comparison = launch.comparison;
  return (
    <div className="app-stack">
      <section className="cz-card" aria-label="Launch status">
        <h2>{stageLabel[launch.stage]}</h2>
        <p>
          {[launch.area, launch.service, launch.environment]
            .filter(Boolean)
            .join(" · ")}
        </p>
        {!pending && launch.reason ? <p>{launch.reason}</p> : null}
        <dl>
          <dt>Exposure started</dt>
          <dd>
            {launch.exposedAt ? `${moment(launch.exposedAt)} UTC` : "Not yet"}
          </dd>
          <dt>Next protection check</dt>
          <dd>
            {launch.nextCheckAt
              ? `${moment(launch.nextCheckAt)} UTC`
              : "Not scheduled"}
          </dd>
          <dt>Minimum window ends</dt>
          <dd>
            {launch.windowEnd ? `${moment(launch.windowEnd)} UTC` : "Not set"}
          </dd>
        </dl>
      </section>
      {comparison ? (
        <section className="cz-card" aria-label="Product metric comparison">
          <h2>Product metric comparison</h2>
          <p>
            {comparison.metric} · {comparison.experiment}
          </p>
          <p>
            {moment(comparison.windowStart)} – {moment(comparison.windowEnd)}{" "}
            UTC
          </p>
          {comparison.status === "ready" ? (
            <>
              <div className="app-table">
                <table aria-label="Control and treatment results">
                  <thead>
                    <tr>
                      <th scope="col">Result</th>
                      {comparison.groups.map((group, index) => (
                        <th key={group.variant} scope="col">
                          {index === 0 ? "Control" : "Treatment"} ·{" "}
                          {group.variant}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    <tr>
                      <th scope="row">Value</th>
                      {comparison.groups.map((group) => (
                        <td key={group.variant}>{group.value}</td>
                      ))}
                    </tr>
                    <tr>
                      <th scope="row">Samples</th>
                      {comparison.groups.map((group) => (
                        <td key={group.variant}>{group.sampleCount}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
              <p>Treatment − control: {comparison.difference}</p>
            </>
          ) : (
            <p>
              Comparison unavailable:{" "}
              {comparison.reason === "stale"
                ? "the observation is stale"
                : comparison.reason === "invalid"
                  ? "the result is invalid"
                  : "verified data is missing"}
              .
            </p>
          )}
          <h3>Approved decision criteria</h3>
          <p>{comparison.criteria}</p>
        </section>
      ) : null}
      {pending ? (
        <section className="cz-card" aria-label="Pending launch decision">
          <h2>Launch needs attention</h2>
          <p>{pending.reason}</p>
          {launch.decisionPending ? (
            <p role="status">Waiting for the Orchestrator.</p>
          ) : null}
          {launch.decisionRejection ? (
            <p role="status">{launch.decisionRejection}</p>
          ) : null}
          {launch.canDecide && onDecide ? (
            <>
              <Field
                label={
                  pending.actions.includes("promote")
                    ? "Decision note (required to promote)"
                    : "Decision note"
                }
              >
                {(control) => (
                  <textarea
                    {...control}
                    className="cz-textarea"
                    maxLength={10_000}
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                  />
                )}
              </Field>
              <div className="app-tags">
                {pending.actions.map((action) => (
                  <Button
                    key={action}
                    disabled={
                      busy || (action === "promote" && note.trim() === "")
                    }
                    onClick={() => {
                      setBusy(true);
                      setMessage(null);
                      void onDecide(pending.id, action, note).then((result) => {
                        setBusy(false);
                        setMessage(result ?? "Decision requested.");
                      });
                    }}
                  >
                    {actionLabel[action]}
                  </Button>
                ))}
              </div>
            </>
          ) : null}
        </section>
      ) : null}
      {message ? <p role="status">{message}</p> : null}
      <section className="cz-card" aria-label="Protection readings">
        <h2>Latest protection readings</h2>
        {launch.readings.length === 0 ? (
          <p>No readings yet.</p>
        ) : (
          <ul>
            {launch.readings.map((reading) => (
              <li key={JSON.stringify([reading.metric, reading.variant])}>
                <strong>{reading.metric}</strong> ·{" "}
                {reading.variant ?? "Service-wide"}:{" "}
                {reading.value ??
                  `Unavailable (${reading.problem ?? "unknown"})`}
                {reading.sampleCount === null
                  ? null
                  : ` · ${reading.sampleCount} samples`}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="cz-card" aria-label="Launch effects">
        <h2>Provider effects</h2>
        {launch.effects.length === 0 ? (
          <p>No effects requested.</p>
        ) : (
          <ul>
            {launch.effects.map(({ effect, outcome }) => (
              <li key={effect}>
                {effectLabel[effect] ?? effect}: {outcome}
              </li>
            ))}
          </ul>
        )}
        {launch.stage === "protected" || launch.stage === "promoted" ? (
          <p>The deployed service version was not reverted.</p>
        ) : null}
      </section>
    </div>
  );
}

export function LaunchScreen({ id, launch }: { id: string; launch: string }) {
  const { api, session, go, cycle } = useStudio();
  const loaded = useLoad(() => api.artifact(session.token, id), id);
  useFollow(id, loaded.reload);
  const artifact = loaded.data;
  const view = artifact?.launches?.find((item) => item.launch === launch);
  const artifactTitle = artifact ? cycle.title(artifact) : id.slice(0, 8);
  return (
    <Shell
      crumbs={[
        { label: "Home", route: { screen: "home" } },
        { label: artifactTitle, route: { screen: "artifact", id } },
        { label: "Launch" },
      ]}
      active=""
    >
      <div className="app-page">
        <PageHeader
          eyebrow="Launch"
          title={view?.area ?? "Launch"}
          onBack={() => go({ screen: "artifact", id })}
          backLabel="Artifact"
        />
        {loaded.refusal ? (
          <p role="status">{refusalText(loaded.refusal)}</p>
        ) : null}
        {view ? (
          <LaunchDetails
            key={view.pending?.id ?? view.launch}
            launch={view}
            onDecide={async (request, action, note) => {
              const answer = await api.decideLaunch(
                session.token,
                id,
                launch,
                request,
                action,
                note,
              );
              loaded.reload();
              return isApiRefusal(answer) ? refusalText(answer) : null;
            }}
          />
        ) : !loaded.refusal ? (
          <p>{artifact ? "No such launch." : "Reading launch…"}</p>
        ) : null}
      </div>
    </Shell>
  );
}

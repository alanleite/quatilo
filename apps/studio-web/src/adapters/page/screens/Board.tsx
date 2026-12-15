// A stage's board, one column per step the navigation file names, and a
// stage's section, the artifacts whose latest flow is one of its flows.

import { useState } from "react";
import type { Artifact, Flows } from "../../../domain/api.ts";
import { allActive } from "../../../domain/artifact-list.ts";
import {
  artifactRow,
  stateLabel,
  stateTone,
} from "../../../domain/artifacts.ts";
import {
  type BoardCard,
  board,
  canStartNew,
  latestRun,
  sectionArtifacts,
  type TitleOf,
} from "../../../domain/cycle.ts";
import {
  type Navigation,
  type Section,
  type Stage,
  stageById,
} from "../../../domain/navigation.ts";
import { refusalText } from "../../../domain/refusal.ts";
import type { Route } from "../../../domain/route.ts";
import { FeedbackMessage } from "../kit/components.tsx";
import { Button, Tag } from "../kit/elements.tsx";
import { PageHeader } from "../kit/layout.tsx";
import { Shell } from "../shell.tsx";
import { startFlow } from "../start.ts";
import { useStudio } from "../studio.tsx";
import { ArtifactsScreen } from "./Artifacts.tsx";

function Card({ card, go }: { card: BoardCard; go: (route: Route) => void }) {
  const open = () =>
    go(
      card.step === null
        ? { screen: "artifact", id: card.artifact }
        : { screen: "step", flowRun: card.flowRun, step: card.step },
    );
  return (
    <section className="cz-card app-card">
      <h4 className="cz-card__heading">
        <button type="button" className="app-link" onClick={open}>
          {card.title}
        </button>
      </h4>
      <div className="app-card__body">
        <span className="app-tags">
          <Tag
            tone={card.state === "finished" ? "green" : stateTone[card.state]}
            label={
              card.state === "finished"
                ? `${card.flowName} finished`
                : stateLabel[card.state]
            }
          />
          {card.version !== null && card.state !== "finished" ? (
            <Tag tone="neutral" label={`v${card.version}`} />
          ) : null}
        </span>
        <p>
          {card.state === "finished"
            ? card.note
            : `${card.flowName} · ${card.stepName ?? ""}`}
        </p>
        <button
          type="button"
          className="app-link app-card__more"
          onClick={() => go({ screen: "artifact", id: card.artifact })}
        >
          The artifact's journey
        </button>
      </div>
    </section>
  );
}

export function BoardView({
  navigation,
  stage,
  flows,
  artifacts,
  title,
  busy,
  error,
  onStart,
  go,
  refusal = null,
}: {
  /** Why the last read of the flows or artifacts failed; what shows is from before it. */
  refusal?: string | null;
  navigation: Navigation;
  stage: Stage;
  flows: Flows;
  artifacts: readonly Artifact[] | null;
  title: TitleOf;
  busy: boolean;
  error: string | null;
  onStart: (flow: string) => void;
  go: (route: Route) => void;
}) {
  const columns =
    artifacts === null
      ? null
      : board(navigation, stage, flows, artifacts, title);
  const starts = stage.start.filter((b) => canStartNew(flows, b));
  return (
    <div className="app-page app-page--board">
      <PageHeader
        eyebrow={`${stage.label} · board`}
        title={`Where each piece of work stands in ${stage.label}`}
        intro={
          stage.intro ??
          "Each column is a step the navigation file names; each card is an artifact at that step."
        }
        {...(starts.length > 0
          ? {
              actions: starts.map((b) => (
                <Button
                  key={b.flow}
                  variant="secondary"
                  disabled={busy}
                  onClick={() => onStart(b.flow)}
                >
                  + {b.label}
                </Button>
              )),
            }
          : {})}
      />
      {error ? (
        <div className="app-notice">
          <FeedbackMessage title="Not started" text={error} />
        </div>
      ) : null}
      {refusal ? (
        <div className="app-notice">
          <FeedbackMessage title="Not read" text={refusal} />
        </div>
      ) : null}

      {columns === null ? (
        <p>Loading the artifacts…</p>
      ) : (
        <div
          className="app-board"
          style={{ ["--columns" as string]: String(columns.length) }}
        >
          {columns.map((column) => (
            <section key={column.id} className="app-col">
              <div className="app-col__head">
                <h3>{column.label}</h3>
                <span>{column.cards.length}</span>
                <small>{column.note}</small>
              </div>
              {column.cards.length === 0 ? (
                <p className="app-col__empty">Nothing here.</p>
              ) : (
                column.cards.map((card) => (
                  <Card key={card.artifact} card={card} go={go} />
                ))
              )}
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

export function SectionView({
  stage,
  section,
  artifacts,
  title,
  go,
  refusal = null,
}: {
  refusal?: string | null;
  stage: Stage;
  section: Section;
  artifacts: readonly Artifact[] | null;
  title: TitleOf;
  go: (route: Route) => void;
}) {
  const listed =
    artifacts === null ? null : sectionArtifacts(section, artifacts);
  return (
    <div className="app-page">
      <PageHeader
        eyebrow={stage.label}
        title={section.label}
        intro="The artifacts whose latest flow run is one of this section's flows, newest first."
      />
      {refusal ? (
        <div className="app-notice">
          <FeedbackMessage title="Not read" text={refusal} />
        </div>
      ) : null}
      {listed === null ? (
        <p>Loading the artifacts…</p>
      ) : listed.length === 0 ? (
        <p className="app-empty">No artifact here yet.</p>
      ) : (
        <section className="cz-init-group">
          {listed.map((artifact) => {
            const row = artifactRow(artifact);
            const run = latestRun(artifact);
            return (
              <button
                key={artifact.id}
                type="button"
                className="cz-init-row cz-init-row--interactive"
                onClick={() => go({ screen: "artifact", id: artifact.id })}
              >
                <span className="cz-init-row__main">
                  <strong className="cz-init-row__title">
                    {title(artifact)}
                  </strong>
                  <span className="cz-init-row__summary">{row.status}</span>
                </span>
                <span className="cz-init-row__stage">
                  <span className="cz-init-row__stage-text">
                    {run?.flow.name}
                  </span>
                  <small className="cz-init-row__detail">
                    By {artifact.createdBy}
                  </small>
                </span>
              </button>
            );
          })}
        </section>
      )}
    </div>
  );
}

export function MissingView({ what }: { what: string }) {
  return (
    <div className="app-page">
      <PageHeader
        eyebrow="Studio"
        title="Not found"
        intro={`${what} does not exist in the app's navigation file.`}
      />
    </div>
  );
}

export function BoardScreen({
  stage: stageId,
  section: sectionId,
}: {
  stage: string;
  section: string | null;
}) {
  const { api, session, go, cycle } = useStudio();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolved = cycle.resolved;
  if (resolved?.mode === "generic")
    return <ArtifactsScreen filters={allActive} problems={resolved.problems} />;
  const navigation = resolved?.navigation ?? null;
  const stage = navigation ? stageById(navigation, stageId) : null;
  const section =
    sectionId === null
      ? null
      : (stage?.sections.find((s) => s.id === sectionId) ?? null);
  const active =
    sectionId === null ? `stage/${stageId}` : `stage/${stageId}/${sectionId}`;
  const crumbs = [
    { label: "Home", route: { screen: "home" } as const },
    ...(stage
      ? [
          sectionId === null
            ? { label: stage.label }
            : {
                label: stage.label,
                route: {
                  screen: "stage" as const,
                  stage: stage.id,
                  section: null,
                },
              },
        ]
      : []),
    ...(section ? [{ label: section.label }] : []),
  ];
  const body = () => {
    if (navigation === null || cycle.flows === null)
      return (
        <p className="app-page">
          {cycle.refusal ? refusalText(cycle.refusal) : "Loading the flows…"}
        </p>
      );
    if (stage === null || stage.coming !== null)
      return <MissingView what={`A stage "${stageId}" with a board`} />;
    if (sectionId !== null && section === null)
      return (
        <MissingView what={`A section "${sectionId}" of ${stage.label}`} />
      );
    if (section !== null)
      return (
        <SectionView
          stage={stage}
          section={section}
          artifacts={cycle.artifacts}
          title={cycle.title}
          go={go}
          refusal={cycle.refusal ? refusalText(cycle.refusal) : null}
        />
      );
    if (stage.board.length === 0)
      return <MissingView what={`A board of ${stage.label}`} />;
    return (
      <BoardView
        navigation={navigation}
        stage={stage}
        flows={cycle.flows}
        artifacts={cycle.artifacts}
        title={cycle.title}
        busy={busy}
        error={error}
        refusal={cycle.refusal ? refusalText(cycle.refusal) : null}
        go={go}
        onStart={(flow) => {
          setBusy(true);
          setError(null);
          void startFlow(api, session.token, flow, null).then((answer) => {
            setBusy(false);
            if ("kind" in answer) setError(refusalText(answer));
            else go(answer);
          });
        }}
      />
    );
  };
  return (
    <Shell crumbs={crumbs} active={active}>
      {body()}
    </Shell>
  );
}

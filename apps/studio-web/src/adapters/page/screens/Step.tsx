// A step: its fields from the version's own structure, the person's inputs,
// comments, the rule's progress with the reactions, the history, and the
// round's state. Every action goes to Studio, which decides it again.

import { useEffect, useRef, useState } from "react";
import type {
  ApiRefusal,
  Artifact,
  ArtifactEvent,
  CommentAnchor,
  FlowRun,
  Json,
  ReactionKind,
  Step,
} from "../../../domain/api.ts";
import { isApiRefusal } from "../../../domain/api.ts";
import {
  flowRunOf,
  initials,
  moment,
  nextStep,
  stepNav,
} from "../../../domain/artifacts.ts";
import { commentProblem } from "../../../domain/composer.ts";
import {
  type Journey,
  journey,
  journeyText,
  type MeterView,
  meter,
  pathProgress,
} from "../../../domain/cycle.ts";
import {
  type Drafts,
  type FieldView,
  isUnsaved,
  parseInput,
  valueDraft,
  valueText,
} from "../../../domain/fields.ts";
import type { PathRule } from "../../../domain/navigation.ts";
import { refusalText } from "../../../domain/refusal.ts";
import {
  type ReopenForm,
  reopenClosed,
  stepReopenOffer,
  supersededNotice,
} from "../../../domain/reopen.ts";
import type { Route } from "../../../domain/route.ts";
import {
  isPlanRefused,
  reactionPlan,
  type StepPage,
  stepPage,
} from "../../../domain/step-page.ts";
import { FieldBody, knownComponents, UnknownNote } from "../fields.tsx";
import { saveFile, VersionFiles } from "../files.tsx";
import { useFollow } from "../follow-hook.ts";
import { FeedbackMessage } from "../kit/components.tsx";
import { Button, Chip, Tag } from "../kit/elements.tsx";
import { PageHeader, ReviewLayout } from "../kit/layout.tsx";
import { DocBlock, ReviewerRow, StepNav } from "../kit/review.tsx";
import { type InputSave, saveLeftInputs } from "../leaving.ts";
import { performReaction } from "../reaction.ts";
import { createSerial } from "../serial.ts";
import { type Crumb, Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { Writing } from "../writing.tsx";
import { ChangeNav } from "./ArtifactEvents.tsx";
import { GenerationFiles } from "./GenerationFiles.tsx";
import { useLoad } from "./load.ts";
import { type OnReopen, ReopenPanel, SupersededBanner } from "./Reopen.tsx";
import {
  useVersionFiles,
  VersionFiles as RolloutFiles,
} from "./VersionFiles.tsx";

/** What the cycle adds to a step: the eyebrow, the artifact's title, its journey and the meter. */
export type StepCycle = Readonly<{
  eyebrow: string;
  subtitle: string;
  journey: Journey;
  meter: MeterView | null;
  path?: readonly string[];
  workLabel?: string;
  executionLabel?: string;
  pathRules?: readonly PathRule[];
  artifact?: Artifact;
  events?: readonly ArtifactEvent[] | null;
}>;

export type StepHandlers = Readonly<{
  type: (field: FieldView, text: string) => void;
  value?: (field: FieldView, value: Json) => void;
  leave: (field: FieldView) => void;
  /** Resolves true once Studio accepted the comment. */
  comment: (
    field: string,
    text: string,
    anchor?: CommentAnchor,
  ) => Promise<boolean>;
  readFile?: (version: number, path: string) => Promise<string | ApiRefusal>;
  react: (reaction: ReactionKind) => void;
  retry: () => void;
  go: (route: Route) => void;
  /** Downloads a file of the shown version, when the screen can. */
  download?: (path: string) => void;
  /** Reopens the step with a reason (specs/110-reopen-step), when the screen can. */
  reopen?: OnReopen;
}>;

const plural = (count: number, word: string) =>
  `${count} ${word}${count === 1 ? "" : "s"}`;

const headingId = (name: string) =>
  `field-${name.replace(/[^A-Za-z0-9_-]/g, "_")}`;

function FieldBlock({
  view,
  page,
  drafts,
  busy,
  on,
}: {
  view: FieldView;
  page: StepPage;
  drafts: Drafts;
  busy: boolean;
  on: StepHandlers;
}) {
  const entries = page.comments[view.name] ?? [];
  const comments = entries.map((c) => ({
    id: c.id,
    author: c.person,
    text: c.text,
    meta: `${moment(c.at)} UTC`,
  }));
  const finished = page.banner?.kind === "finished";
  const { version } = page;
  const readFile = on.readFile;
  const approved = page.approvedInputs[view.name] ?? [];
  const kicker = view.readOnly
    ? `Filled by AI · v${page.version ?? "?"}`
    : finished
      ? "Input · what each approver wrote"
      : "Your input";
  return (
    <DocBlock
      panel
      kicker={kicker}
      title={view.label}
      titleId={headingId(view.name)}
      {...(view.required ? { titleNote: "required" } : {})}
      chips={
        view.added ? (
          <Chip variant="suggested" label="Added by AI" />
        ) : view.readOnly ? (
          <Chip variant="inherited" label="By AI" />
        ) : (
          <Chip variant="own" label="Yours" />
        )
      }
      comments={comments}
      commentVersion={version}
      commentDisabled={busy}
      {...(page.canComment
        ? {
            onAddComment: (text: string, anchor?: CommentAnchor) =>
              on.comment(view.name, text, anchor),
          }
        : {})}
      renderBody={(review) =>
        finished && !view.readOnly ? (
          approved.length === 0 ? (
            <p className="app-empty">No approver filled it.</p>
          ) : (
            <ul className="app-inputs">
              {view.known ? null : (
                <li>
                  <UnknownNote component={view.component} />
                </li>
              )}
              {approved.map((i) => (
                <li key={i.person}>
                  <strong>{i.person}</strong>
                  <p style={{ whiteSpace: "pre-wrap" }}>{valueText(i.value)}</p>
                </li>
              ))}
            </ul>
          )
        ) : (
          <FieldBody
            view={view}
            editable={!view.readOnly && page.canEdit && !busy}
            draft={drafts[view.name]}
            labelledBy={headingId(view.name)}
            onType={(text) => on.type(view, text)}
            onValue={(value) => on.value?.(view, value)}
            onLeave={() => on.leave(view)}
            {...(version !== null && readFile
              ? {
                  review: {
                    ...review,
                    scope: String(version),
                    files: page.files,
                    comments: entries,
                    readFile: (path: string) => readFile(version, path),
                  },
                }
              : {})}
          />
        )
      }
    />
  );
}

function Banner({ page, on }: { page: StepPage; on: StepHandlers }) {
  const banner = page.banner;
  if (banner === null) return null;
  switch (banner.kind) {
    case "writing":
      return <Writing banner={banner} />;
    case "waiting":
      return <FeedbackMessage title="Waiting" text={banner.text} />;
    case "finished":
      return (
        <FeedbackMessage
          tone="confirmed"
          title="Finished"
          text={`${banner.text} Approved by ${page.approvals.map((a) => a.person).join(", ") || "nobody"}. It can no longer change.`}
        />
      );
    case "failed":
      return (
        <FeedbackMessage
          title="The round failed"
          text={`${banner.text}${banner.problems.length > 0 ? ` What was wrong with the last result: ${banner.problems.join("; ")}` : ""}`}
          {...(banner.retry
            ? { action: { label: "Ask AI again", onClick: on.retry } }
            : {})}
        />
      );
  }
}

function RulePanel({
  page,
  busy,
  on,
}: {
  page: StepPage;
  busy: boolean;
  on: StepHandlers;
}) {
  const { rule } = page;
  const finished = page.banner?.kind === "finished";
  const rows = finished ? page.approvals : page.reactions;
  const missing = rule.roles.filter((r) => !r.met);
  const note = page.approve?.note ?? page.requestRevision?.note ?? null;
  return (
    <section className="cz-reviewers" aria-label="Approval">
      <span className="cz-kicker">Approval</span>
      <div className="app-counter">
        <strong>
          {rule.counted} of {rule.minPeople}
        </strong>
        <span>
          {rule.minPeople === 1
            ? "at least 1 person"
            : `at least ${rule.minPeople} people`}
          {rule.met ? " · rule met" : ""}
        </span>
      </div>
      <div className="app-meter" aria-hidden="true">
        {Array.from(
          { length: Math.max(rule.minPeople, rule.counted) },
          (_, i) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: one mark per place in the rule
            <i key={i} className={i < rule.counted ? "on" : undefined} />
          ),
        )}
      </div>
      {rule.roles.length > 0 ? (
        <div className="app-roles">
          {rule.roles.map((r) => (
            <Chip
              key={r.role}
              variant={r.met ? "own" : "suggested"}
              label={r.met ? `${r.role} ✓` : `${r.role}: needed`}
            />
          ))}
        </div>
      ) : null}
      {page.feedback ? (
        <div className="app-reaction" role="status">
          {page.feedback.mine ? <strong>{page.feedback.mine}</strong> : null}
          <span>{page.feedback.status}</span>
        </div>
      ) : null}
      <ul className="cz-reviewers__list">
        {rows.map((r) => (
          <ReviewerRow
            key={r.person}
            role={r.roles.join(", ") || "No role"}
            person={r.mine ? `${r.person} (you)` : r.person}
            avatar={{
              initials: initials(r.person),
              tone: r.mine ? "purple" : "blue",
            }}
            status={{
              text: `${r.label}${r.counts ? "" : " · does not count"}`,
              tone: !r.counts
                ? "neutral"
                : r.reaction === "approve"
                  ? "success"
                  : "warning",
            }}
          />
        ))}
        {finished
          ? null
          : missing.map((r) => (
              <ReviewerRow
                key={`missing-${r.role}`}
                role={r.role}
                emptyLabel="Nobody with this role reacted yet"
                status={{ text: "Waiting", tone: "neutral" }}
              />
            ))}
        {rows.length === 0 && missing.length === 0 ? (
          <li className="cz-reviewer">
            <span className="app-empty">No reaction yet.</span>
          </li>
        ) : null}
      </ul>
      <div className="cz-reviewers__note">
        {finished
          ? "This step is finished: nothing on it changes."
          : "Your latest reaction is recorded. You can change it while this version is open."}
      </div>
      {page.approve || page.requestRevision ? (
        <div className="cz-reviewers__actions">
          {page.approve ? (
            <Button
              disabled={busy || !page.approve.enabled}
              onClick={() => on.react("approve")}
            >
              {page.approve.label}
            </Button>
          ) : null}
          {page.requestRevision ? (
            <Button
              variant="secondary"
              disabled={busy || !page.requestRevision.enabled}
              onClick={() => on.react("request-revision")}
            >
              {page.requestRevision.label}
            </Button>
          ) : null}
          {note ? <p className="cz-caption">{note}</p> : null}
        </div>
      ) : null}
    </section>
  );
}

function HistoryPanel({
  page,
  step,
  on,
}: {
  page: StepPage;
  step: Step;
  on: StepHandlers;
}) {
  if (page.history.length === 0 && page.version === null) return null;
  const finished = page.banner?.kind === "finished";
  return (
    <section className="cz-reviewers" aria-label="Versions">
      <span className="cz-kicker">History</span>
      <h2 className="cz-reviewers__heading">Versions</h2>
      <ul className="cz-reviewers__list">
        {!finished && page.version !== null ? (
          <li className="cz-reviewer">
            <span className="cz-avatar cz-avatar--blue" aria-hidden="true">
              v{page.version}
            </span>
            <div className="cz-reviewer__who">
              <strong className="cz-reviewer__role">
                Version {page.version}
              </strong>
              <small className="cz-reviewer__person">Shown above</small>
            </div>
            <span className="cz-reviewer__status cz-reviewer__status--success">
              Current
            </span>
          </li>
        ) : null}
        {page.history
          .toSorted((a, b) => b.number - a.number)
          .map((h) => (
            <li key={h.number} className="cz-reviewer">
              <span className="cz-avatar cz-avatar--purple" aria-hidden="true">
                v{h.number}
              </span>
              <div className="cz-reviewer__who">
                <strong className="cz-reviewer__role">
                  <button
                    type="button"
                    className="app-link"
                    onClick={() =>
                      on.go({
                        screen: "version",
                        flowRun: step.flowRun,
                        step: step.step.id,
                        number: h.number,
                      })
                    }
                  >
                    Version {h.number}
                  </button>
                </strong>
                <small className="cz-reviewer__person">
                  {plural(h.comments, "comment")} ·{" "}
                  {plural(h.reactions, "reaction")}
                  {h.writtenBy ? ` · ${h.writtenBy}` : null}
                </small>
              </div>
              <span
                className={`cz-reviewer__status cz-reviewer__status--${h.approved ? "success" : "neutral"}`}
              >
                {h.approved ? "Approved" : "Earlier"}
              </span>
            </li>
          ))}
      </ul>
    </section>
  );
}

export function StepView({
  step,
  run,
  page,
  drafts,
  dropped,
  error,
  busy,
  on,
  cycle = null,
  versionFiles = null,
  reopenForm = reopenClosed,
}: {
  step: Step;
  run: FlowRun | null;
  page: StepPage;
  drafts: Drafts;
  dropped: readonly Readonly<{ label: string; text: string }>[];
  error: string | null;
  busy: boolean;
  on: StepHandlers;
  cycle?: StepCycle | null;
  versionFiles?:
    | readonly Readonly<{ path: string; content: string | null }>[]
    | null;
  /** The reopen form as it starts, so a test can render it open. */
  reopenForm?: ReopenForm;
}) {
  const readOnly = page.fields.filter((f) => f.readOnly);
  const inputs = page.fields.filter((f) => !f.readOnly && !f.added);
  const asked = page.fields.filter((f) => !f.readOnly && f.added);
  const inputVersion =
    page.fields.some((f) => !f.readOnly) && page.banner?.kind !== "finished";
  const shownVersion =
    step.step.state === "finished"
      ? step.content
        ? {
            generationFiles:
              step.content.generationFiles !== undefined
                ? step.content.generationFiles
                : step.history.find(
                    (version) => version.number === step.content?.number,
                  )?.generationFiles,
          }
        : null
      : step.current;
  const sidebar = (
    <>
      {shownVersion ? (
        <GenerationFiles files={shownVersion.generationFiles} />
      ) : null}
      <div className="cz-card app-step-side">
        <h2>
          {step.step.state === "finished"
            ? "Approved files"
            : "Currently considered files"}
        </h2>
        <p>
          {step.step.state === "finished"
            ? "These are the files approved with this step."
            : "Changing the selection invalidates reactions."}
        </p>
        {step.consideredFiles?.length ? (
          <ul>
            {step.consideredFiles.map((file) => (
              <li key={file.id}>{file.name}</li>
            ))}
          </ul>
        ) : (
          <p>No files considered.</p>
        )}
      </div>
      {page.history.length > 0 || page.version !== null ? (
        <div className="cz-card app-step-side">
          <HistoryPanel page={page} step={step} on={on} />
        </div>
      ) : null}
      {inputVersion ? (
        page.feedback?.mine ? (
          <p role="status">
            {page.feedback.mine} {page.feedback.status}
          </p>
        ) : null
      ) : (
        <div className="cz-card app-step-side">
          <RulePanel page={page} busy={busy} on={on} />
        </div>
      )}
      {run ? (
        <div style={{ marginTop: 38 }}>
          <StepNav
            heading={`Steps of ${run.flow.name}`}
            steps={stepNav(run, step.step.id).map((s) => ({ ...s }))}
            onSelect={(id) =>
              on.go({ screen: "step", flowRun: step.flowRun, step: id })
            }
          />
        </div>
      ) : null}
      {cycle ? (
        <div style={{ marginTop: 38 }}>
          <StepNav
            heading="Flows of this artifact"
            steps={[...cycle.journey.entries, ...cycle.journey.others].map(
              (e) => ({
                id: `${e.flow}`,
                title: e.name,
                state:
                  e.flowRun === step.flowRun
                    ? ("active" as const)
                    : e.state.kind === "finished"
                      ? ("done" as const)
                      : ("waiting" as const),
                label:
                  e.flowRun === step.flowRun ? "Now" : journeyText(e.state),
              }),
            )}
            onSelect={(flow) => {
              const entry = [
                ...cycle.journey.entries,
                ...cycle.journey.others,
              ].find((e) => e.flow === flow);
              if (entry?.flowRun && entry.step)
                on.go({
                  screen: "step",
                  flowRun: entry.flowRun,
                  step: entry.step,
                });
              else on.go({ screen: "artifact", id: step.artifact });
            }}
          />
        </div>
      ) : null}
    </>
  );
  return (
    <ReviewLayout
      sidebarLabel="Approval and steps"
      sidebar={sidebar}
      header={
        <>
          <PageHeader
            eyebrow={[
              cycle?.eyebrow ?? null,
              page.flowName,
              page.position
                ? `step ${page.position.index} of ${page.position.total}`
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}
            title={cycle?.subtitle ?? page.title}
            {...(cycle ? { intro: page.title } : {})}
            status={<Tag tone={page.tag.tone} label={page.tag.label} />}
            onBack={() => on.go({ screen: "artifact", id: step.artifact })}
            backLabel={cycle ? "The artifact's journey" : "Artifact"}
          />
          <ChangeNav
            id={step.artifact}
            active="work"
            go={on.go}
            path={
              cycle?.path ??
              cycle?.journey.entries.map((entry) => entry.name) ??
              []
            }
            workLabel={cycle?.workLabel}
            executionLabel={cycle?.executionLabel}
            progress={
              cycle?.pathRules
                ? pathProgress(
                    cycle.pathRules,
                    cycle.artifact ?? null,
                    cycle.events ?? null,
                  )
                : []
            }
          />
        </>
      }
    >
      {page.writtenBy ? <p className="app-note">{page.writtenBy}</p> : null}
      {cycle?.meter ? (
        <div
          className={`app-meter${cycle.meter.thin ? "" : " app-meter--long"}`}
          role="status"
        >
          <strong>{cycle.meter.thin ? "Thin" : "Long"}</strong>
          <span>{cycle.meter.text}</span>
        </div>
      ) : null}
      <SupersededBanner
        notice={supersededNotice(run, step.step.id)}
        go={on.go}
      />
      {page.banner ? (
        <div className="app-notice">
          <Banner page={page} on={on} />
        </div>
      ) : null}
      <ReopenPanel
        offer={stepReopenOffer(step)}
        onReopen={on.reopen}
        initial={reopenForm}
      />
      {error ? (
        <div className="app-notice">
          <FeedbackMessage title="Not done" text={error} />
        </div>
      ) : null}
      {dropped.length > 0 ? (
        <div className="app-notice">
          <FeedbackMessage
            title="A newer version arrived"
            text={`What you typed was not sent to it: ${dropped.map((d) => `${d.label}: “${d.text}”`).join(" · ")}`}
          />
        </div>
      ) : null}
      <div className="app-step-head">
        <span className="cz-kicker">{page.flowName ?? "Current step"}</span>
        <h2 className="cz-card__heading">
          {page.title}{" "}
          {page.version === null ? null : <Tag label={`v${page.version}`} />}
        </h2>
      </div>
      <RolloutFiles files={page.files} state={versionFiles} />
      {readOnly.map((view) => (
        <FieldBlock
          key={view.name}
          view={view}
          page={page}
          drafts={drafts}
          busy={busy}
          on={on}
        />
      ))}
      {inputs.map((view) => (
        <FieldBlock
          key={view.name}
          view={view}
          page={page}
          drafts={drafts}
          busy={busy}
          on={on}
        />
      ))}
      {asked.length > 0 ? (
        <section className="cz-question-round">
          <div className="cz-question-round__heading">
            <span className="cz-question-round__mark" aria-hidden="true">
              ✦
            </span>
            <div>
              <h2 className="cz-question-round__title">Questions from AI</h2>
              <p className="cz-question-round__note">
                {page.banner?.kind === "finished"
                  ? "Fields AI added in this version, from the catalog, with what each approver answered."
                  : "Answer each question for the next version."}
              </p>
            </div>
          </div>
          <div style={{ marginTop: 8 }}>
            {asked.map((view) => (
              <FieldBlock
                key={view.name}
                view={view}
                page={page}
                drafts={drafts}
                busy={busy}
                on={on}
              />
            ))}
          </div>
          {page.requestRevision ? (
            <>
              <Button
                disabled={busy || !page.requestRevision.enabled}
                onClick={() => on.react("request-revision")}
              >
                {page.requestRevision.label}
              </Button>
              {page.requestRevision.note ? (
                <p className="cz-caption">{page.requestRevision.note}</p>
              ) : null}
            </>
          ) : null}
        </section>
      ) : null}
      {asked.length === 0 && !page.approve && page.requestRevision ? (
        <div className="app-actions">
          <Button
            disabled={busy || !page.requestRevision.enabled}
            onClick={() => on.react("request-revision")}
          >
            {page.requestRevision.label}
          </Button>
          {page.requestRevision.note ? (
            <p className="cz-caption">{page.requestRevision.note}</p>
          ) : null}
        </div>
      ) : null}
      {asked.length === 0 && page.approve ? (
        <div className="app-actions">
          <Button
            disabled={busy || !page.approve.enabled}
            onClick={() => on.react("approve")}
          >
            {page.approve.label}
          </Button>
          {page.requestRevision ? (
            <Button
              variant="secondary"
              disabled={busy || !page.requestRevision.enabled}
              onClick={() => on.react("request-revision")}
            >
              {page.requestRevision.label}
            </Button>
          ) : null}
          {page.approve.note ? (
            <p className="cz-caption">{page.approve.note}</p>
          ) : null}
        </div>
      ) : null}
      {asked.length === 0 && page.approveNote ? (
        <p className="app-approve-note" role="note">
          {page.approveNote}
        </p>
      ) : null}
      {run?.steps
        .filter(
          (entry) => entry.id !== step.step.id && entry.state === "finished",
        )
        .map((entry) => (
          <section className="cz-card app-step-content" key={entry.id}>
            <span className="cz-kicker">{run.flow.name}</span>
            <h2 className="cz-card__heading">{entry.name}</h2>
            <p>Finished.</p>
            <Button
              variant="secondary"
              onClick={() =>
                on.go({ screen: "step", flowRun: run.id, step: entry.id })
              }
            >
              Open {entry.name}
            </Button>
          </section>
        ))}
      <VersionFiles files={page.files} onDownload={on.download} />
    </ReviewLayout>
  );
}

type Loaded = Readonly<{
  step: Step;
  artifact: Artifact | null;
  events: readonly ArtifactEvent[] | null;
}>;

export function StepScreen({
  flowRun,
  step: stepId,
}: {
  flowRun: string;
  step: string;
}) {
  const { api, session, go, cycle: shared } = useStudio();
  const loaded = useLoad<Loaded>(async () => {
    const step = await api.step(session.token, flowRun, stepId);
    if (isApiRefusal(step)) return step;
    const artifact = await api.artifact(session.token, step.artifact);
    const events = await api.artifactEvents(session.token, step.artifact);
    return {
      step,
      artifact: isApiRefusal(artifact) ? null : artifact,
      events: isApiRefusal(events) ? null : events.events,
    };
  }, `${flowRun}/${stepId}`);
  const [drafts, setDrafts] = useState<Drafts>({});
  const [dropped, setDropped] = useState<
    readonly { label: string; text: string }[]
  >([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [serial] = useState(createSerial);
  useFollow(loaded.data?.step.artifact ?? null, loaded.reload);

  const data = loaded.data;
  const run = data?.artifact ? flowRunOf(data.artifact, flowRun) : null;
  const page = data
    ? stepPage(data.step, run, session.username, knownComponents, drafts)
    : null;
  const version = page?.version ?? null;
  const versionFiles = useVersionFiles(
    api,
    session.token,
    flowRun,
    stepId,
    version,
    page?.files ?? [],
  );

  // A newer version drops the drafts typed on another one, and shows their
  // text; a draft Studio now holds is no longer a draft.
  useEffect(() => {
    if (page === null) return;
    const stale = Object.entries(drafts).filter(
      ([, d]) => d.version !== version,
    );
    const saved = Object.entries(drafts).filter(([name, d]) => {
      const field = page.fields.find((f) => f.name === name);
      return (
        d.version === version &&
        field !== undefined &&
        !isUnsaved(d, field.value)
      );
    });
    if (stale.length === 0 && saved.length === 0) return;
    const shown = stale
      .filter(([, d]) => d.text.trim() !== "")
      .map(([name, d]) => ({
        label: page.fields.find((f) => f.name === name)?.label ?? name,
        text: d.text,
      }));
    if (shown.length > 0) setDropped(shown);
    const gone = new Set([...stale, ...saved].map(([name]) => name));
    setDrafts(
      Object.fromEntries(Object.entries(drafts).filter(([n]) => !gone.has(n))),
    );
  }, [page, drafts, version]);

  const refused = (answer: unknown) => {
    if (!isApiRefusal(answer)) return false;
    setError(refusalText(answer));
    return true;
  };

  const save: InputSave = (field, at, value) =>
    api.saveInput(session.token, flowRun, stepId, field, at, value);
  const leaving = useRef(
    (_unloading: boolean): Promise<unknown> => Promise.resolve(),
  );
  leaving.current = (unloading) =>
    saveLeftInputs(
      page,
      drafts,
      unloading
        ? save
        : (field, at, value) => serial(() => save(field, at, value)),
    );
  useEffect(() => {
    const unload = () => void leaving.current(true);
    window.addEventListener("pagehide", unload);
    return () => {
      void leaving
        .current(false)
        .finally(() => window.removeEventListener("pagehide", unload));
    };
  }, []);

  const on: StepHandlers = {
    go,
    type: (field, text) => {
      if (version === null) return;
      setDrafts({
        ...drafts,
        [field.name]: parseInput(field.component, text, version),
      });
    },
    value: (field, value) => {
      if (version === null) return;
      setDrafts((previous) => ({
        ...previous,
        [field.name]: valueDraft(value, version),
      }));
    },
    leave: (field) => {
      const draft = drafts[field.name];
      if (version === null || draft === undefined || draft.problem !== null)
        return;
      if (!isUnsaved(draft, field.value)) return;
      void serial(() =>
        api.saveInput(
          session.token,
          flowRun,
          stepId,
          field.name,
          version,
          draft.value,
        ),
      ).then((answer) => {
        if (!refused(answer)) setError(null);
        loaded.reload();
      });
    },
    comment: async (field, text, anchor) => {
      if (version === null) return false;
      const problem = commentProblem(text);
      if (problem !== null) {
        setError(problem);
        return false;
      }
      setBusy(true);
      const answer = await api.comment(
        session.token,
        flowRun,
        stepId,
        version,
        field,
        text,
        anchor,
      );
      setBusy(false);
      const accepted = !refused(answer);
      if (accepted) setError(null);
      loaded.reload();
      return accepted;
    },
    readFile: (number, path) =>
      api.versionFile(session.token, flowRun, stepId, number, path),
    react: (reaction) => {
      if (page === null) return;
      const plan = reactionPlan(page, drafts, reaction);
      if (isPlanRefused(plan)) {
        setError(plan.text);
        return;
      }
      setBusy(true);
      void serial(() =>
        performReaction(
          api,
          session.token,
          flowRun,
          stepId,
          plan,
          data?.step.selectionRevision,
        ),
      ).then((answer) => {
        setBusy(false);
        if (isApiRefusal(answer)) {
          setError(refusalText(answer));
          loaded.reload();
          return;
        }
        setError(null);
        setDrafts({});
        const next = run === null ? null : nextStep(run, stepId);
        if (answer.state === "finished" && next !== null)
          go({ screen: "step", flowRun, step: next });
        else loaded.reload();
      });
    },
    download: (path) => {
      const number = page?.version;
      if (number === null || number === undefined) return;
      void api
        .downloadVersionFile(session.token, flowRun, stepId, number, path)
        .then((answer) => {
          if (isApiRefusal(answer)) setError(refusalText(answer));
          else {
            setError(null);
            saveFile(answer, path.split("/").at(-1) ?? path);
          }
        });
    },
    reopen: async (reason) => {
      const answer = await api.reopenStep(
        session.token,
        flowRun,
        stepId,
        reason,
      );
      if (isApiRefusal(answer)) return answer;
      setError(null);
      go({ screen: "step", flowRun: answer.flowRun, step: stepId });
      return null;
    },
    retry: () => {
      setBusy(true);
      void api.retry(session.token, flowRun, stepId).then((answer) => {
        setBusy(false);
        if (!refused(answer)) setError(null);
        loaded.reload();
      });
    },
  };

  const navigation =
    shared.resolved?.mode === "cycle" ? shared.resolved.navigation : null;
  const stepCycle: StepCycle | null =
    navigation !== null &&
    shared.flows !== null &&
    data?.artifact &&
    run !== null &&
    page !== null
      ? (() => {
          const flow = shared.flows.flows.find((f) => f.id === run.flow.id);
          const requires = (flow?.requires ?? []).map(
            (r) => shared.flows?.flows.find((f) => f.id === r)?.name ?? r,
          );
          return {
            eyebrow:
              requires.length > 0 ? `Requires ${requires.join(", ")}` : "",
            subtitle: shared.title(data.artifact),
            journey: journey(navigation, shared.flows, data.artifact),
            meter: meter(navigation, run.flow.id, stepId, page.fields),
            path: navigation.path,
            workLabel: navigation.workLabel,
            executionLabel: navigation.executionLabel,
            pathRules: navigation.pathRules,
            artifact: data.artifact,
            events: data.events,
          };
        })()
      : null;
  const crumbs: Crumb[] = [
    navigation !== null
      ? { label: "Home", route: { screen: "home" } }
      : { label: "Artifacts", route: { screen: "artifacts" } },
    ...(data?.artifact
      ? [
          {
            label: shared.title(data.artifact),
            route: { screen: "artifact" as const, id: data.artifact.id },
          },
        ]
      : []),
    { label: data?.step.step.name ?? stepId },
  ];
  return (
    <Shell crumbs={crumbs} active="">
      {data && page ? (
        <StepView
          key={`${flowRun}/${stepId}`}
          step={data.step}
          run={run}
          page={page}
          drafts={drafts}
          dropped={dropped}
          error={error ?? (loaded.refusal ? refusalText(loaded.refusal) : null)}
          busy={busy}
          on={on}
          cycle={stepCycle}
          versionFiles={versionFiles}
        />
      ) : (
        <p className="app-page">
          {loaded.refusal ? refusalText(loaded.refusal) : "Loading…"}
        </p>
      )}
    </Shell>
  );
}

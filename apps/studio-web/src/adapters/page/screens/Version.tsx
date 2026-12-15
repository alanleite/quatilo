// An earlier version of a step, read only: its fields, everyone's inputs,
// its comments, its reactions and its files.
import { useState } from "react";
import {
  type ApiRefusal,
  isApiRefusal,
  type Step,
} from "../../../domain/api.ts";
import { initials, moment } from "../../../domain/artifacts.ts";
import { valueText } from "../../../domain/fields.ts";
import { refusalText } from "../../../domain/refusal.ts";
import type { Route } from "../../../domain/route.ts";
import { type VersionPage, versionPage } from "../../../domain/step-page.ts";
import { FieldBody, knownComponents, UnknownNote } from "../fields.tsx";
import { saveFile, VersionFiles } from "../files.tsx";
import { FeedbackMessage } from "../kit/components.tsx";
import { Chip, Tag } from "../kit/elements.tsx";
import { PageHeader } from "../kit/layout.tsx";
import { DocBlock, ReviewerRow } from "../kit/review.tsx";
import { Shell } from "../shell.tsx";
import { useStudio } from "../studio.tsx";
import { GenerationFiles } from "./GenerationFiles.tsx";
import { useLoad } from "./load.ts";
import {
  useVersionFiles,
  VersionFiles as RolloutFiles,
} from "./VersionFiles.tsx";

export function VersionView({
  step,
  version,
  go,
  versionFiles = null,
  readFile,
  onDownload,
  error = null,
}: {
  step: Step;
  version: VersionPage;
  go: (route: Route) => void;
  versionFiles?:
    | readonly Readonly<{ path: string; content: string | null }>[]
    | null;
  readFile?: (path: string) => Promise<string | ApiRefusal>;
  /** Downloads one of the version's files, when the screen can. */
  onDownload?: (path: string) => void;
  /** Why the last download was refused. */
  error?: string | null;
}) {
  return (
    <div className="app-page">
      <PageHeader
        eyebrow={`${step.step.name} · history`}
        title={`Version ${version.number}`}
        status={<Tag tone="neutral" label="Read only" />}
        onBack={() =>
          go({ screen: "step", flowRun: step.flowRun, step: step.step.id })
        }
        backLabel={step.step.name}
      />
      {version.writtenBy ? (
        <p className="app-note">{version.writtenBy}</p>
      ) : null}
      <div className="app-notice">
        <FeedbackMessage
          title="An earlier version"
          text="Everything people wrote on it is shown here, everyone's inputs included. Nothing on it changes."
        />
      </div>
      <GenerationFiles files={version.generationFiles} />
      <div style={{ marginTop: 24 }}>
        <RolloutFiles files={version.files} state={versionFiles} />
        {version.fields.map(({ view, inputs }) => (
          <DocBlock
            key={view.name}
            kicker={view.readOnly ? "Filled by AI" : "Input"}
            title={view.label}
            chips={
              view.added ? (
                <Chip variant="suggested" label="Added by AI" />
              ) : undefined
            }
            comments={(version.comments[view.name] ?? []).map((c) => ({
              id: c.id,
              author: c.person,
              text: c.text,
              meta: `${moment(c.at)} UTC`,
            }))}
          >
            {view.readOnly ? (
              <FieldBody
                view={view}
                editable={false}
                draft={undefined}
                labelledBy=""
                onType={() => {}}
                onLeave={() => {}}
                {...(readFile
                  ? {
                      review: {
                        scope: `${step.flowRun}/${step.step.id}/${version.number}`,
                        files: version.files,
                        comments: version.comments[view.name] ?? [],
                        readFile,
                      },
                    }
                  : {})}
              />
            ) : inputs.length === 0 ? (
              <p className="app-empty">Nobody filled it.</p>
            ) : (
              <ul className="app-inputs">
                {view.known ? null : (
                  <li>
                    <UnknownNote component={view.component} />
                  </li>
                )}
                {inputs.map((i) => (
                  <li key={i.person}>
                    <strong>{i.person}</strong>
                    <p style={{ whiteSpace: "pre-wrap" }}>
                      {valueText(i.value)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </DocBlock>
        ))}
      </div>
      <section className="cz-reviewers" style={{ marginTop: 26 }}>
        <span className="cz-kicker">Reactions</span>
        <ul className="cz-reviewers__list">
          {version.reactions.length === 0 ? (
            <li className="cz-reviewer">
              <span className="app-empty">No reaction.</span>
            </li>
          ) : (
            version.reactions.map((r, index) => (
              <ReviewerRow
                // biome-ignore lint/suspicious/noArrayIndexKey: every reaction of the version, in order
                key={index}
                role={r.roles.join(", ") || "No role"}
                person={`${r.person} · ${moment(r.at)} UTC`}
                avatar={{ initials: initials(r.person), tone: "blue" }}
                status={{
                  text: `${r.label}${r.counts ? "" : " · does not count"}`,
                  tone: r.reaction === "approve" ? "success" : "warning",
                }}
              />
            ))
          )}
        </ul>
      </section>
      <VersionFiles files={version.files} onDownload={onDownload} />
      {error ? <p role="alert">{error}</p> : null}
    </div>
  );
}

export function VersionScreen({
  flowRun,
  step: stepId,
  number,
}: {
  flowRun: string;
  step: string;
  number: number;
}) {
  const { api, session, go } = useStudio();
  const [error, setError] = useState<string | null>(null);
  const loaded = useLoad(
    () => api.step(session.token, flowRun, stepId),
    `${flowRun}/${stepId}`,
  );
  const step = loaded.data;
  const version =
    step === null
      ? null
      : versionPage(step, number, knownComponents, session.username);
  const versionFiles = useVersionFiles(
    api,
    session.token,
    flowRun,
    stepId,
    version?.number ?? null,
    version?.files ?? [],
  );
  return (
    <Shell
      crumbs={[
        { label: "Artifacts", route: { screen: "artifacts" } },
        {
          label: step?.step.name ?? stepId,
          route: { screen: "step", flowRun, step: stepId },
        },
        { label: `Version ${number}` },
      ]}
    >
      {step && version ? (
        <VersionView
          step={step}
          version={version}
          go={go}
          versionFiles={versionFiles}
          readFile={(path) =>
            api.versionFile(session.token, flowRun, stepId, number, path)
          }
          error={error}
          onDownload={(path) => {
            void api
              .downloadVersionFile(session.token, flowRun, stepId, number, path)
              .then((answer) => {
                if (isApiRefusal(answer)) setError(refusalText(answer));
                else {
                  setError(null);
                  saveFile(answer, path.split("/").at(-1) ?? path);
                }
              });
          }}
        />
      ) : (
        <p className="app-page">
          {loaded.refusal
            ? refusalText(loaded.refusal)
            : step
              ? `This step has no earlier version ${number}.`
              : "Loading…"}
        </p>
      )}
    </Shell>
  );
}

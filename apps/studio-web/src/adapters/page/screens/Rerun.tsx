import { useState } from "react";
import type { ArtifactEvent } from "../../../domain/api.ts";
import type { RerunOption } from "../../../domain/cycle.ts";
import {
  type RerunForm,
  rerunAnswered,
  rerunCancelled,
  rerunClosed,
  rerunConfirmed,
  rerunOpened,
  rerunStatus,
} from "../../../domain/executions.ts";
import { FeedbackMessage, Textarea } from "../kit/components.tsx";
import { Button, Tag } from "../kit/elements.tsx";

export type OnRestart = (
  run: string,
  note: string | null,
) => Promise<string | null>;

export function RerunPanel({
  option,
  events,
  onRestart,
  initial = rerunClosed,
}: {
  option: RerunOption | null;
  events: readonly ArtifactEvent[] | null;
  onRestart: OnRestart;
  initial?: RerunForm;
}) {
  const [form, setForm] = useState<RerunForm>(initial);
  if (option === null) return null;
  const status =
    form.asked === null ? null : rerunStatus(events ?? [], form.asked);
  const confirm = () => {
    const request = { run: option.run, since: events?.at(-1)?.position ?? "0" };
    const next = rerunConfirmed(form, option.run);
    setForm(next.form);
    if (next.send === null) return;
    void onRestart(next.send.run, next.send.note).then((refused) =>
      setForm((current) => rerunAnswered(current, refused, request)),
    );
  };
  return (
    <section className="cz-card app-rerun" aria-label="Run again">
      <p>
        <strong>{option.label}</strong> <Tag label={option.state} />
      </p>
      {status !== null ? (
        <p
          role="status"
          className={`app-rerun__status app-rerun__status--${status.kind}`}
        >
          {status.text}
        </p>
      ) : null}
      {!option.canRestart ? (
        <p className="cz-caption">{option.reason}</p>
      ) : form.open ? (
        <fieldset className="app-rerun__form" disabled={form.sending}>
          <legend>Run again</legend>
          <label>
            <input type="radio" name={`mode-${option.run}`} checked readOnly />{" "}
            From scratch: a new run, the same inputs, a clean branch
          </label>
          <label>
            <input type="radio" name={`mode-${option.run}`} disabled />{" "}
            Continue: not available yet
          </label>
          <p className="app-rerun__warning">
            Running from scratch rebuilds the branch and replaces the code of
            the open pull request.
          </p>
          <Textarea
            label="Note for the session"
            optional
            rows={3}
            value={form.note}
            onChange={(note) => setForm({ ...form, note })}
          />
          {form.error ? (
            <FeedbackMessage title="Not done" text={form.error} />
          ) : null}
          <Button onClick={confirm}>Run again from scratch</Button>{" "}
          <Button variant="quiet" onClick={() => setForm(rerunCancelled(form))}>
            Cancel
          </Button>
        </fieldset>
      ) : (
        <Button
          variant="secondary"
          disabled={status?.kind === "waiting"}
          onClick={() => setForm(rerunOpened(form))}
        >
          Run again
        </Button>
      )}
    </section>
  );
}

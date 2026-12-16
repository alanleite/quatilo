// Reopening a finished step (specs/110-reopen-step): the step page's offer
// with its reason form, the notice on a superseded run, and the artifact's
// reopenings. Studio decides each reopening again when it arrives.
import { useState } from "react";
import type { ApiRefusal, Artifact } from "../../../domain/api.ts";
import {
  type ReopenForm,
  type ReopenOffer,
  reopenAnswered,
  reopenCancelled,
  reopenClosed,
  reopenConfirmed,
  reopenings,
  reopenOpened,
  reopenTyped,
  type SupersededNotice,
} from "../../../domain/reopen.ts";
import type { Route } from "../../../domain/route.ts";
import { FeedbackMessage, Field } from "../kit/components.tsx";
import { Button, Tag } from "../kit/elements.tsx";

/** Sends the reason; resolves null once Studio reopened, else its refusal. */
export type OnReopen = (reason: string) => Promise<ApiRefusal | null>;

export function ReopenPanel({
  offer,
  onReopen,
  initial = reopenClosed,
}: {
  offer: ReopenOffer;
  onReopen: OnReopen | undefined;
  initial?: ReopenForm;
}) {
  const [form, setForm] = useState<ReopenForm>(initial);
  if (offer.kind === "none") return null;
  if (offer.kind === "cannot")
    return (
      <section className="app-reopen" aria-label="Reopen this step">
        <p className="app-reopen__note" role="note">
          {offer.note}
        </p>
      </section>
    );
  const confirm = () => {
    const next = reopenConfirmed(form);
    setForm(next.form);
    if (next.send === null || onReopen === undefined) return;
    void onReopen(next.send).then((refusal) =>
      setForm((current) => reopenAnswered(current, refusal)),
    );
  };
  const type = (reason: string) =>
    setForm((current) => reopenTyped(current, reason));
  return (
    <section className="cz-card app-reopen" aria-label="Reopen this step">
      {form.open ? (
        <fieldset className="app-reopen__form" disabled={form.sending}>
          <legend>Reopen this step</legend>
          <p className="app-reopen__warning">{offer.explanation}</p>
          <Field
            label="Why reopen it?"
            help="Required. The new flow run keeps it, and AI reads it when it writes the next versions."
            error={form.error ?? undefined}
          >
            {(control) => (
              <textarea
                className="cz-textarea"
                rows={4}
                required
                {...control}
                value={form.reason}
                onChange={(event) => type(event.target.value)}
                onInput={(event) => type(event.currentTarget.value)}
              />
            )}
          </Field>
          <div className="app-actions">
            <Button onClick={confirm}>
              {form.sending ? "Reopening…" : "Reopen"}
            </Button>
            <Button
              variant="quiet"
              onClick={() => setForm(reopenCancelled(form))}
            >
              Cancel
            </Button>
          </div>
        </fieldset>
      ) : (
        <Button variant="secondary" onClick={() => setForm(reopenOpened(form))}>
          Reopen this step
        </Button>
      )}
    </section>
  );
}

/** The step page's banner on a superseded run, with the step in the newer run. */
export function SupersededBanner({
  notice,
  go,
}: {
  notice: SupersededNotice | null;
  go: (route: Route) => void;
}) {
  if (notice === null) return null;
  const open = notice.open;
  return (
    <div className="app-notice">
      <FeedbackMessage
        title="Superseded"
        text={notice.text}
        locked
        {...(open === null
          ? {}
          : {
              action: {
                label: "Open this step in the newer run",
                onClick: () =>
                  go({
                    screen: "step",
                    flowRun: open.flowRun,
                    step: open.step,
                  }),
              },
            })}
      />
    </div>
  );
}

/** The artifact's reopenings, newest first: who reopened which step, why, and the run it superseded. */
export function ReopenHistory({
  artifact,
  go,
}: {
  artifact: Artifact;
  go: (route: Route) => void;
}) {
  const list = reopenings(artifact);
  if (list.length === 0) return null;
  return (
    <section className="app-reopenings" aria-label="Reopenings">
      <h2 className="app-h">
        Reopened
        <small>earlier flow runs stay as they were, marked superseded</small>
      </h2>
      <ul>
        {list.map((entry) => (
          <li key={entry.run.id} className="cz-card">
            <p>
              <strong>{entry.flowName}</strong>, flow run {entry.run.ordinal}:{" "}
              {entry.from.text}
            </p>
            <p className="app-reopened__reason">{entry.from.reason}</p>
            {entry.superseded === null ? null : (
              <p className="app-note">
                <Tag label="Superseded" />{" "}
                <button
                  type="button"
                  className="app-link"
                  onClick={() =>
                    go({
                      screen: "step",
                      flowRun: entry.from.flowRun,
                      step: entry.from.step,
                    })
                  }
                >
                  Flow run {entry.superseded.ordinal}, as it was
                </button>
              </p>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

// Archiving an artifact (specs/037-artifact-archive): the artifact page's
// archive panel. The archived artifacts are the artifacts list with Archived
// chosen (specs/070-studio-web-parity).
import { useState } from "react";
import type { Artifact } from "../../../domain/api.ts";
import { isApiRefusal } from "../../../domain/api.ts";
import { archiveState } from "../../../domain/artifacts.ts";
import { archiveRefusalText } from "../../../domain/refusal.ts";
import { FeedbackMessage } from "../kit/components.tsx";
import { Button } from "../kit/elements.tsx";
import type { useStudio } from "../studio.tsx";

/** Archives or unarchives; the refusal's text, or null when done. */
export type OnArchive = (archive: boolean) => Promise<string | null>;

export async function runArchive(
  archive: boolean,
  onArchive: OnArchive,
  setBusy: (busy: boolean) => void,
  setError: (error: string | null) => void,
) {
  setBusy(true);
  setError(null);
  try {
    setError(await onArchive(archive));
  } catch {
    setError("The request failed. Please try again.");
  } finally {
    setBusy(false);
  }
}

/** On the artifact page: the archived banner with Unarchive, or the Archive action. */
export function ArchivePanel({
  artifact,
  onArchive,
}: {
  artifact: Artifact;
  onArchive: OnArchive;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const state = archiveState(artifact);
  const act = (archive: boolean) => {
    void runArchive(archive, onArchive, setBusy, setError);
  };
  return (
    <section
      className={state.archived ? "app-notice app-archived" : "app-archive"}
      aria-label="Archive"
    >
      {state.archived ? (
        <>
          <p>
            <strong>Archived.</strong> {state.text}
          </p>
          <Button
            variant="secondary"
            disabled={busy}
            onClick={() => act(false)}
          >
            Unarchive
          </Button>
        </>
      ) : (
        <>
          <Button
            variant="quiet"
            disabled={busy || !state.canArchive}
            onClick={() => act(true)}
          >
            Archive
          </Button>
          {state.reason ? (
            <small className="app-note">{state.reason}</small>
          ) : null}
        </>
      )}
      {error ? <FeedbackMessage title="Not done" text={error} /> : null}
    </section>
  );
}

/** Archives or unarchives an artifact through the API, as the page does. */
export const archiveWith =
  (
    api: ReturnType<typeof useStudio>["api"],
    token: string,
    id: string,
    done: () => void,
  ): OnArchive =>
  async (archive) => {
    const answer = archive
      ? await api.archiveArtifact(token, id)
      : await api.unarchiveArtifact(token, id);
    done();
    return isApiRefusal(answer) ? archiveRefusalText(answer) : null;
  };

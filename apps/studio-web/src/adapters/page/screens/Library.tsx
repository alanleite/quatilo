import { useState } from "react";
import {
  type FlowRun,
  isApiRefusal,
  type Library,
} from "../../../domain/api.ts";
import { fileSize, historyText } from "../../../domain/library.ts";
import { refusalText } from "../../../domain/refusal.ts";
import { saveFile } from "../files.tsx";
import { useFollow } from "../follow-hook.ts";
import { Button, Tag } from "../kit/elements.tsx";
import { newOperationId } from "../operation-id.ts";
import { useStudio } from "../studio.tsx";
import { useLoad } from "./load.ts";

export function LibraryHistory({
  library,
  flowRuns = [],
}: {
  library: Library;
  flowRuns?: readonly FlowRun[];
}) {
  const historyKeys = new Map<string, number>();
  return (
    <details>
      <summary>File history</summary>
      <ul>
        {library.history.map((event) => {
          const base = JSON.stringify(event);
          const count = historyKeys.get(base) ?? 0;
          historyKeys.set(base, count + 1);
          return (
            <li key={`${base}-${count}`}>
              {historyText(event, library.files, flowRuns)}
            </li>
          );
        })}
      </ul>
    </details>
  );
}

export function LibraryPanel({
  artifact,
  archived,
  embedded = false,
  flowRuns = [],
}: {
  artifact: string;
  archived: boolean;
  embedded?: boolean;
  /** The artifact's flow runs, to name where each history entry happened. */
  flowRuns?: readonly FlowRun[];
}) {
  const { api, session } = useStudio();
  const loaded = useLoad(
    () => api.library(session.token, artifact),
    `library:${artifact}`,
  );
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState<
    | { kind: "attach"; file: File; operationId: string }
    | {
        kind: "consider";
        file: string;
        considered: boolean;
        operationId: string;
      }
    | null
  >(null);
  useFollow(artifact, loaded.reload);

  async function upload(file: File, operationId = newOperationId()) {
    setBusy(true);
    const answer = await api.attachFile(
      session.token,
      artifact,
      file,
      operationId,
    );
    setBusy(false);
    setError(isApiRefusal(answer) ? refusalText(answer) : null);
    setRetry(
      isApiRefusal(answer) && answer.code === "unreachable"
        ? { kind: "attach", file, operationId }
        : null,
    );
    loaded.reload();
  }

  async function toggle(
    file: string,
    considered: boolean,
    operationId = newOperationId(),
  ) {
    setBusy(true);
    const answer = await api.considerFile(
      session.token,
      artifact,
      file,
      considered,
      operationId,
    );
    setBusy(false);
    setError(isApiRefusal(answer) ? refusalText(answer) : null);
    setRetry(
      isApiRefusal(answer) && answer.code === "unreachable"
        ? { kind: "consider", file, considered, operationId }
        : null,
    );
    loaded.reload();
  }

  async function download(file: string, name: string) {
    const answer = await api.downloadFile(session.token, artifact, file);
    if (isApiRefusal(answer)) {
      setError(refusalText(answer));
      return;
    }
    saveFile(answer, name);
  }

  return (
    <section className={embedded ? "app-others" : "app-page"}>
      <div className="cz-card">
        <h2>File library</h2>
        <p>Files are available to colleagues and AI models.</p>
        <p>Changing considered files invalidates reactions on the open step.</p>
        {error || loaded.refusal ? (
          <p role="alert">
            {error ?? (loaded.refusal && refusalText(loaded.refusal))}
          </p>
        ) : null}
        {retry && !archived ? (
          <Button
            disabled={busy}
            variant="secondary"
            onClick={() => {
              if (retry.kind === "attach")
                void upload(retry.file, retry.operationId);
              else void toggle(retry.file, retry.considered, retry.operationId);
            }}
          >
            Retry last request
          </Button>
        ) : null}
        {!archived ? (
          <label>
            Attach a file{" "}
            <input
              type="file"
              disabled={busy}
              onChange={(event) => {
                const file = event.currentTarget.files?.[0];
                event.currentTarget.value = "";
                if (file) void upload(file);
              }}
            />
          </label>
        ) : (
          <p>This artifact is archived; files can still be downloaded.</p>
        )}
        {loaded.data?.files.length ? (
          <ul>
            {loaded.data.files.map((file) => (
              <li key={file.id}>
                <Button
                  variant="quiet"
                  onClick={() => void download(file.id, file.name)}
                >
                  {file.name}
                </Button>{" "}
                {fileSize(file.size)}{" "}
                <Tag label={file.considered ? "Considered" : "Disregarded"} />
                {!archived ? (
                  <Button
                    variant="secondary"
                    disabled={busy}
                    onClick={() => void toggle(file.id, !file.considered)}
                  >
                    {file.considered ? "Disregard" : "Consider"}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <p>
            {loaded.data
              ? "No files attached."
              : loaded.refusal
                ? "The file library could not be loaded."
                : "Loading files…"}
          </p>
        )}
        {loaded.data?.history.length ? (
          <LibraryHistory library={loaded.data} flowRuns={flowRuns} />
        ) : null}
      </div>
    </section>
  );
}

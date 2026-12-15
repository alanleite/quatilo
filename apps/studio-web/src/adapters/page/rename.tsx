import { useId, useState } from "react";
import {
  type Rename,
  renameAnswered,
  renameClosed,
  renameOpened,
  renameSubmitted,
} from "../../domain/artifacts.ts";
import { Button } from "./kit/elements.tsx";

export type OnRename = (title: string) => Promise<string | null>;

export function RenameTitle({
  title,
  onRename,
  initial = renameClosed,
}: {
  title: string;
  onRename: OnRename;
  initial?: Rename;
}) {
  const [state, setState] = useState<Rename>(initial);
  const inputId = useId();
  const errorId = useId();
  if (!state.editing)
    return (
      <Button variant="secondary" onClick={() => setState(renameOpened(title))}>
        Rename
      </Button>
    );
  const save = () => {
    const next = renameSubmitted(state);
    setState(next.state);
    if (next.send === null) return;
    void onRename(next.send).then((refusal) =>
      setState((current) => renameAnswered(current, refusal)),
    );
  };
  return (
    <form
      className="app-rename"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <label htmlFor={inputId} className="app-rename__label">
        Title
      </label>
      <input
        id={inputId}
        className="app-rename__input"
        value={state.draft}
        disabled={state.sending}
        aria-invalid={state.error !== null}
        aria-describedby={state.error === null ? undefined : errorId}
        onChange={(event) =>
          setState({ ...state, draft: event.target.value, error: null })
        }
        onKeyDown={(event) => {
          if (event.key === "Escape") setState(renameClosed);
        }}
      />
      <Button type="submit" disabled={state.sending}>
        Save
      </Button>
      <Button
        variant="quiet"
        disabled={state.sending}
        onClick={() => setState(renameClosed)}
      >
        Cancel
      </Button>
      {state.error !== null ? (
        <p id={errorId} role="alert" className="app-rename__error">
          {state.error}
        </p>
      ) : null}
    </form>
  );
}

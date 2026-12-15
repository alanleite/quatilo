import { useEffect, useState } from "react";
import { type FileEntry, isApiRefusal } from "../../../domain/api.ts";
import type { StudioApi } from "../../../ports.ts";
import { Markdown } from "../fields.tsx";
import { DocBlock } from "../kit/review.tsx";

type FileContent = Readonly<{ path: string; content: string | null }>;
type FilesState = readonly FileContent[];

export async function loadVersionFiles(
  api: StudioApi,
  token: string,
  flowRun: string,
  step: string,
  version: number,
  files: readonly FileEntry[],
): Promise<FilesState> {
  return Promise.all(
    files
      .filter((file) => file.path === "spec.md" || file.path === "rollout.json")
      .map(async ({ path }) => {
        try {
          const content = await api.versionFile(
            token,
            flowRun,
            step,
            version,
            path,
          );
          return { path, content: isApiRefusal(content) ? null : content };
        } catch {
          return { path, content: null };
        }
      }),
  );
}

export function visibleVersionFiles(
  state: Readonly<{ key: string; files: FilesState }> | null,
  key: string,
): FilesState | null {
  return state?.key === key ? state.files : null;
}

export function useVersionFiles(
  api: StudioApi,
  token: string,
  flowRun: string,
  step: string,
  version: number | null,
  files: readonly FileEntry[],
): FilesState | null {
  const key = JSON.stringify([
    flowRun,
    step,
    version,
    files.map((file) => file.path),
  ]);
  const [state, setState] = useState<Readonly<{
    token: string;
    key: string;
    files: FilesState;
  }> | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: key includes every file path, not the changing array identity
  useEffect(() => {
    let active = true;
    if (version !== null)
      void loadVersionFiles(api, token, flowRun, step, version, files).then(
        (result) => {
          if (active) setState({ token, key, files: result });
        },
      );
    return () => {
      active = false;
    };
  }, [api, token, flowRun, step, version, key]);
  return state?.token === token ? visibleVersionFiles(state, key) : null;
}

export function VersionFiles({
  files,
  state,
}: {
  files: readonly FileEntry[];
  state: FilesState | null;
}) {
  return files
    .filter((file) => file.path === "spec.md" || file.path === "rollout.json")
    .map(({ path }) => {
      const file = state?.find((entry) => entry.path === path);
      return (
        <DocBlock key={path} panel kicker="File of this version" title={path}>
          {state === null ? (
            <p role="status">Loading file…</p>
          ) : !file || file.content === null ? (
            <p role="alert">Could not load this file.</p>
          ) : path === "spec.md" ? (
            <Markdown text={file.content} />
          ) : (
            <pre className="app-md__pre">
              <code>{file.content}</code>
            </pre>
          )}
        </DocBlock>
      );
    });
}

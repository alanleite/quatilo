// StudioApi over HTTP (specs/007-studio/contracts/api.md): every call to
// `<base><path>` with the token as a bearer, its JSON body, or the refusal.
// The updates stream is read with fetch, since an EventSource cannot send the
// token's header.
import {
  type ApiRefusal,
  apiRefusal,
  type ArtifactEvent,
  isApiRefusal,
  type ListQuery,
  refusalOf,
  type UpdateEvent,
  unreachable,
} from "../domain/api.ts";
import type { StudioApi } from "../ports.ts";

type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export const keepaliveBytes = 60_000;

const enc = encodeURIComponent;

/**
 * The events of an SSE text: comment lines are keep-alives, `event: changed`
 * a change and `event: ready` the collection stream's start, read as `open`.
 */
export function sseEvents(block: string): readonly UpdateEvent[] {
  const lines = block.split(/\r?\n/);
  const named = (name: string) =>
    lines.some((l) => l.startsWith("event:") && l.slice(6).trim() === name);
  if (named("changed")) return ["changed"];
  if (named("ready")) return ["open"];
  return lines.some((l) => l.startsWith(":")) ? ["alive"] : [];
}

/** The query of a versioned list, with only the parameters given. */
export function listSearch(query: ListQuery): string {
  const params = new URLSearchParams();
  if (query.archive !== undefined) params.set("archive", query.archive);
  if (query.flow !== undefined) params.set("flow", query.flow);
  if (query.step !== undefined) params.set("step", query.step);
  if (query.needsMe !== undefined) params.set("needsMe", String(query.needsMe));
  if (query.executionStopped !== undefined)
    params.set("executionStopped", String(query.executionStopped));
  if (query.updatedSince !== undefined)
    params.set("updatedSince", query.updatedSince);
  if (query.limit !== undefined) params.set("limit", String(query.limit));
  if (query.cursor !== undefined) params.set("cursor", query.cursor);
  const text = params.toString();
  return text === "" ? "" : `?${text}`;
}

export function createHttpStudioApi(
  base: string,
  fetchFn: Fetch = (input, init) => fetch(input, init),
): StudioApi {
  const root = base.replace(/\/+$/, "");
  let keepaliveInFlight = 0;

  async function call<T>(
    method: string,
    path: string,
    token: string | null,
    body?: unknown,
    outlivesPage = false,
  ): Promise<T | ApiRefusal> {
    const payload = body === undefined ? undefined : JSON.stringify(body);
    const bytes =
      outlivesPage && payload !== undefined
        ? new TextEncoder().encode(payload).length
        : 0;
    const keepalive =
      outlivesPage && keepaliveInFlight + bytes <= keepaliveBytes;
    if (keepalive) keepaliveInFlight += bytes;
    try {
      return await answerOf<T>(method, path, token, payload, keepalive);
    } finally {
      if (keepalive) keepaliveInFlight -= bytes;
    }
  }

  async function answerOf<T>(
    method: string,
    path: string,
    token: string | null,
    payload: string | undefined,
    keepalive: boolean,
  ): Promise<T | ApiRefusal> {
    let response: Response;
    try {
      response = await fetchFn(`${root}${path}`, {
        method,
        headers: {
          ...(token === null ? {} : { authorization: `Bearer ${token}` }),
          ...(payload === undefined
            ? {}
            : { "content-type": "application/json" }),
        },
        ...(payload === undefined ? {} : { body: payload }),
        ...(keepalive ? { keepalive } : {}),
      });
    } catch {
      return unreachable();
    }
    let text: string;
    try {
      text = await response.text();
    } catch {
      return unreachable("Studio's answer was cut off");
    }
    let parsed: unknown = null;
    try {
      parsed = text === "" ? null : JSON.parse(text);
    } catch {
      if (response.ok) return unreachable("Studio's answer could not be read");
    }
    if (!response.ok) return refusalOf(response.status, parsed);
    if (parsed === null && response.status !== 204)
      return unreachable("Studio's answer was empty");
    return parsed as T;
  }

  /**
   * An updates stream: `open` when it connects (`openOnConnect`) or on
   * `event: ready`, then its keep-alives and changes.
   */
  const stream = (
    path: string,
    token: string,
    signal: AbortSignal,
    openOnConnect: boolean,
  ): AsyncIterable<UpdateEvent | ApiRefusal> => ({
    async *[Symbol.asyncIterator]() {
      let response: Response;
      try {
        response = await fetchFn(`${root}${path}`, {
          headers: { authorization: `Bearer ${token}` },
          signal,
        });
      } catch {
        if (!signal.aborted) yield unreachable();
        return;
      }
      if (!response.ok || response.body === null) {
        const text = await response.text().catch(() => "");
        let parsed: unknown = null;
        try {
          parsed = text === "" ? null : JSON.parse(text);
        } catch {}
        yield refusalOf(response.status, parsed);
        return;
      }
      if (openOnConnect) yield "open";
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) return;
          buffer += decoder.decode(value, { stream: true });
          const blocks = buffer.split(/\r?\n\r?\n/);
          buffer = blocks.pop() ?? "";
          for (const block of blocks)
            for (const event of sseEvents(block)) yield event;
        }
      } catch {
        if (!signal.aborted) yield unreachable("the updates stream broke");
        return;
      } finally {
        reader.cancel().catch(() => {});
      }
    },
  });

  /** The bytes of a file, or the refusal. */
  const download = async (
    path: string,
    token: string,
  ): Promise<Blob | ApiRefusal> => {
    try {
      const response = await fetchFn(`${root}${path}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      if (response.ok) return await response.blob();
      const text = await response.text().catch(() => "");
      let parsed: unknown = null;
      try {
        parsed = text === "" ? null : JSON.parse(text);
      } catch {}
      return refusalOf(response.status, parsed);
    } catch {
      return unreachable();
    }
  };

  const stepPath = (flowRun: string, step: string) =>
    `/flow-runs/${enc(flowRun)}/steps/${enc(step)}`;

  return {
    signIn: (username, password) =>
      call("POST", "/sessions", null, { username, password }),
    signOut: (token) => call("DELETE", "/sessions", token),
    catalog: (token) => call("GET", "/catalog", token),
    flows: (token) => call("GET", "/flows", token),
    startFlowRun: (token, flow, artifact) =>
      call("POST", "/flow-runs", token, {
        flow,
        ...(artifact === null ? {} : { artifact }),
      }),
    artifacts: async (token, archived = false) => {
      const answer = await call<{ artifacts: never }>(
        "GET",
        archived ? "/artifacts?archived=true" : "/artifacts",
        token,
      );
      return isApiRefusal(answer) ? answer : answer.artifacts;
    },
    archiveArtifact: (token, id) =>
      call("POST", `/artifacts/${enc(id)}/archive`, token),
    unarchiveArtifact: (token, id) =>
      call("POST", `/artifacts/${enc(id)}/unarchive`, token),
    renameArtifact: (token, id, title) =>
      call("PUT", `/artifacts/${enc(id)}/title`, token, { title }),
    artifact: (token, id) => call("GET", `/artifacts/${enc(id)}`, token),
    library: (token, id) => call("GET", `/artifacts/${enc(id)}/files`, token),
    considerFile: (token, artifact, file, considered, operationId) =>
      call(
        "PUT",
        `/artifacts/${enc(artifact)}/files/${enc(file)}/consideration`,
        token,
        {
          considered,
          operationId,
        },
      ),
    attachFile: async (token, artifact, file, operationId) => {
      const form = new FormData();
      form.set("name", file.name);
      form.set("operationId", operationId);
      form.set("file", file);
      try {
        const response = await fetchFn(
          `${root}/artifacts/${enc(artifact)}/files`,
          {
            method: "POST",
            headers: { authorization: `Bearer ${token}` },
            body: form,
          },
        );
        const data = await response.json();
        return response.ok ? data : refusalOf(response.status, data);
      } catch {
        return unreachable();
      }
    },
    downloadFile: async (token, artifact, file) => {
      try {
        const response = await fetchFn(
          `${root}/artifacts/${enc(artifact)}/files/${enc(file)}`,
          {
            headers: { authorization: `Bearer ${token}` },
          },
        );
        return response.ok
          ? await response.blob()
          : refusalOf(response.status, await response.json());
      } catch {
        return unreachable();
      }
    },
    artifactList: (token, query) =>
      call("GET", `/v1/artifacts${listSearch(query)}`, token),
    artifactEvents: (token, id) =>
      call("GET", `/artifacts/${enc(id)}/events`, token),
    artifactEventStream: (token, artifact, after, signal) => ({
      async *[Symbol.asyncIterator]() {
        let response: Response;
        try {
          response = await fetchFn(
            `${root}/artifacts/${enc(artifact)}/events/stream?after=${enc(after)}`,
            { headers: { authorization: `Bearer ${token}` }, signal },
          );
        } catch {
          if (!signal.aborted) yield unreachable();
          return;
        }
        if (!response.ok || response.body === null) {
          let parsed: unknown = null;
          try {
            parsed = await response.json();
          } catch {}
          yield refusalOf(response.status, parsed);
          return;
        }
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) return;
            buffer += decoder.decode(value, { stream: true });
            const blocks = buffer.split(/\r?\n\r?\n/);
            buffer = blocks.pop() ?? "";
            for (const block of blocks) {
              const data = block
                .split(/\r?\n/)
                .find((line) => line.startsWith("data:"));
              if (data) yield JSON.parse(data.slice(5).trim()) as ArtifactEvent;
            }
          }
        } catch {
          if (!signal.aborted)
            yield unreachable("the artifact event stream broke");
        } finally {
          reader.cancel().catch(() => {});
        }
      },
    }),
    step: (token, flowRun, step) => call("GET", stepPath(flowRun, step), token),
    versionFile: async (token, flowRun, step, version, path) => {
      const segments = path.split("/");
      if (
        !path.isWellFormed() ||
        segments.some(
          (part) =>
            !part || part === "." || part === ".." || part.includes("\\"),
        )
      )
        return apiRefusal(404, "not-found", "no such file");
      let response: Response;
      try {
        response = await fetchFn(
          `${root}${stepPath(flowRun, step)}/versions/${version}/files/${segments.map(enc).join("/")}`,
          { method: "GET", headers: { authorization: `Bearer ${token}` } },
        );
      } catch {
        return unreachable();
      }
      if (!response.ok) {
        const body = await response.json().catch(() => null);
        return refusalOf(response.status, body);
      }
      try {
        return new TextDecoder("utf-8", { fatal: true }).decode(
          await response.arrayBuffer(),
        );
      } catch {
        return unreachable("Studio's file could not be read");
      }
    },
    downloadVersionFile: (token, flowRun, step, version, path) =>
      download(
        `${stepPath(flowRun, step)}/versions/${version}/files/${path
          .split("/")
          .map(enc)
          .join("/")}`,
        token,
      ),
    saveInput: (token, flowRun, step, field, version, value) =>
      call(
        "PUT",
        `${stepPath(flowRun, step)}/inputs/${enc(field)}`,
        token,
        { version, value },
        true,
      ),
    comment: (token, flowRun, step, version, field, text, anchor) =>
      call("POST", `${stepPath(flowRun, step)}/comments`, token, {
        version,
        field,
        text,
        ...(anchor === undefined ? {} : { anchor }),
      }),
    react: (token, flowRun, step, version, reaction, selectionRevision) =>
      call("POST", `${stepPath(flowRun, step)}/reactions`, token, {
        version,
        reaction,
        ...(selectionRevision === undefined ? {} : { selectionRevision }),
      }),
    retry: (token, flowRun, step) =>
      call("POST", `${stepPath(flowRun, step)}/retry`, token),
    reopenStep: (token, flowRun, step, reason) =>
      call("POST", `${stepPath(flowRun, step)}/reopen`, token, { reason }),
    resolveExecutionRun: (token, artifact, executionRun, note) =>
      call(
        "POST",
        `/artifacts/${enc(artifact)}/execution-runs/${enc(executionRun)}/resolve`,
        token,
        { note },
      ),
    restartExecutionRun: (token, artifact, executionRun, mode, note) =>
      call(
        "POST",
        `/artifacts/${enc(artifact)}/execution-runs/${enc(executionRun)}/restart`,
        token,
        { mode, note },
      ),
    updates: (token, artifact, signal) =>
      stream(`/artifacts/${enc(artifact)}/updates`, token, signal, true),
    listUpdates: (token, signal) =>
      stream("/v1/artifacts/updates", token, signal, false),
    decideLaunch: (token, artifact, launch, request, action, note) =>
      call(
        "POST",
        `/artifacts/${enc(artifact)}/launches/${enc(launch)}/decisions`,
        token,
        { request, action, note },
      ),
  };
}

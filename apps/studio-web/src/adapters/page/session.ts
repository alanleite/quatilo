// The session in the browser (specs/008-studio-web/data-model.md): kept in
// storage under `quatilo.session`, dropped when it expired or cannot be read,
// and forgotten on any `unauthenticated` answer.
import {
  type ApiRefusal,
  isApiRefusal,
  type Session,
} from "../../domain/api.ts";
import { signInRefusalText } from "../../domain/refusal.ts";
import type { StudioApi } from "../../ports.ts";

export const sessionKey = "quatilo.session";

type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export type SessionStore = Readonly<{
  read: () => Session | null;
  write: (session: Session) => void;
  clear: () => void;
}>;

export function sessionStore(
  storage: Storage,
  now: () => number,
): SessionStore {
  const clear = () => storage.removeItem(sessionKey);
  return {
    read: () => {
      try {
        const value = JSON.parse(
          storage.getItem(sessionKey) ?? "null",
        ) as Partial<Session> | null;
        if (
          typeof value?.token === "string" &&
          typeof value.username === "string" &&
          typeof value.expiresAt === "string" &&
          Date.parse(value.expiresAt) > now()
        )
          return {
            token: value.token,
            username: value.username,
            expiresAt: value.expiresAt,
          };
      } catch {}
      clear();
      return null;
    },
    write: (session) => storage.setItem(sessionKey, JSON.stringify(session)),
    clear,
  };
}

/** Signs in and keeps the session; a refusal is worded for the sign-in form. */
export async function signIn(
  api: StudioApi,
  store: SessionStore,
  username: string,
  password: string,
): Promise<Session | Readonly<{ kind: "refused"; text: string }>> {
  const answer = await api.signIn(username, password);
  if (isApiRefusal(answer))
    return { kind: "refused", text: signInRefusalText(answer) };
  store.write(answer);
  return answer;
}

export async function signOut(
  api: StudioApi,
  store: SessionStore,
  token: string,
): Promise<boolean> {
  const answer = await api.signOut(token);
  if (isApiRefusal(answer) && answer.code !== "unauthenticated") return false;
  if (store.read()?.token === token) store.clear();
  return true;
}

const ended = (value: unknown): value is ApiRefusal =>
  isApiRefusal(value) && value.code === "unauthenticated";

/**
 * The API as the signed-in page uses it: any `unauthenticated` answer forgets
 * the session and calls `signedOut`, so the page returns to sign-in.
 */
export function guarded(
  api: StudioApi,
  store: SessionStore,
  signedOut: () => void,
): StudioApi {
  const watch =
    <A extends unknown[], R>(call: (...args: A) => Promise<R>) =>
    async (...args: A): Promise<R> => {
      const answer = await call(...args);
      if (ended(answer)) {
        store.clear();
        signedOut();
      }
      return answer;
    };
  const afterStream = async (token: string, signal: AbortSignal) => {
    if (signal.aborted) return;
    let current = store.read();
    if (current === null) {
      signedOut();
      return;
    }
    if (current.token !== token) return;
    const result = await api.flows(token);
    if (signal.aborted) return;
    current = store.read();
    if (current === null) {
      signedOut();
    } else if (current.token === token && ended(result)) {
      store.clear();
      signedOut();
    }
  };
  return {
    signIn: api.signIn,
    signOut: api.signOut,
    catalog: watch(api.catalog),
    flows: watch(api.flows),
    startFlowRun: watch(api.startFlowRun),
    artifacts: watch(api.artifacts),
    artifactList: watch(api.artifactList),
    archiveArtifact: watch(api.archiveArtifact),
    unarchiveArtifact: watch(api.unarchiveArtifact),
    renameArtifact: watch(api.renameArtifact),
    artifact: watch(api.artifact),
    library: watch(api.library),
    attachFile: watch(api.attachFile),
    considerFile: watch(api.considerFile),
    downloadFile: watch(api.downloadFile),
    artifactEvents: watch(api.artifactEvents),
    artifactEventStream: (token, artifact, after, signal) => ({
      async *[Symbol.asyncIterator]() {
        let refused = false;
        for await (const event of api.artifactEventStream(
          token,
          artifact,
          after,
          signal,
        )) {
          if (ended(event)) {
            store.clear();
            signedOut();
            refused = true;
          }
          yield event;
        }
        if (!refused) await afterStream(token, signal);
      },
    }),
    step: watch(api.step),
    versionFile: watch(api.versionFile),
    downloadVersionFile: watch(api.downloadVersionFile),
    saveInput: watch(api.saveInput),
    comment: watch(api.comment),
    react: watch(api.react),
    retry: watch(api.retry),
    reopenStep: watch(api.reopenStep),
    restartExecutionRun: watch(api.restartExecutionRun),
    resolveExecutionRun: watch(api.resolveExecutionRun),
    decideLaunch: watch(api.decideLaunch),
    listUpdates: (token, signal) => ({
      async *[Symbol.asyncIterator]() {
        let refused = false;
        for await (const event of api.listUpdates(token, signal)) {
          if (ended(event)) {
            store.clear();
            signedOut();
            refused = true;
          }
          yield event;
        }
        if (!refused) await afterStream(token, signal);
      },
    }),
    updates: (token, artifact, signal) => ({
      async *[Symbol.asyncIterator]() {
        let refused = false;
        for await (const event of api.updates(token, artifact, signal)) {
          if (ended(event)) {
            store.clear();
            signedOut();
            refused = true;
          }
          yield event;
        }
        if (!refused) await afterStream(token, signal);
      },
    }),
  };
}

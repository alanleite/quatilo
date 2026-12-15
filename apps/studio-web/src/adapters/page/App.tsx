// The page: sign-in, or the signed-in screens by hash route.
import {
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import type { Session } from "../../domain/api.ts";
import { allActive } from "../../domain/artifact-list.ts";
import type { Live } from "../../domain/live.ts";
import { formatRoute, parseRoute, type Route } from "../../domain/route.ts";
import type { StudioApi } from "../../ports.ts";
import { Brand } from "./brand.tsx";
import { useCycle } from "./cycle-hook.ts";
import { TextInput } from "./kit/components.tsx";
import { Button } from "./kit/elements.tsx";
import { ArtifactScreen } from "./screens/Artifact.tsx";
import { ExecutionScreen } from "./screens/ArtifactEvents.tsx";
import { LaunchScreen } from "./screens/Launch.tsx";
import { ArtifactsScreen } from "./screens/Artifacts.tsx";
import { BoardScreen } from "./screens/Board.tsx";
import { HomeScreen } from "./screens/Home.tsx";
import { HowItWorksScreen } from "./screens/HowItWorks.tsx";
import { StepScreen } from "./screens/Step.tsx";
import { VersionScreen } from "./screens/Version.tsx";
import {
  guarded,
  type SessionStore,
  sessionStore,
  signIn,
  signOut,
} from "./session.ts";
import { StudioContext } from "./studio.tsx";

export const UiRoot = ({
  children,
  theme = "dark",
}: {
  children: ReactNode;
  theme?: "light" | "dark";
}) => (
  <div className="cz-ui" data-theme={theme} lang="en">
    {children}
  </div>
);

export function SignInView({
  notice,
  error,
  busy,
  onSubmit,
}: {
  notice: string | null;
  error: string | null;
  busy: boolean;
  onSubmit: (username: string, password: string) => void;
}) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  return (
    <main className="app-signin">
      <Brand />
      <section className="cz-card">
        <h1 className="cz-card__heading">Sign in</h1>
        {notice ? <p className="app-notice">{notice}</p> : null}
        <form
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit(username.trim(), password);
          }}
        >
          <TextInput
            label="Username"
            name="username"
            value={username}
            onChange={setUsername}
          />
          <TextInput
            label="Password"
            name="password"
            type="password"
            value={password}
            onChange={setPassword}
            {...(error ? { error } : {})}
          />
          <div>
            <Button
              type="submit"
              disabled={busy || username.trim() === "" || password === ""}
            >
              Sign in
            </Button>
          </div>
        </form>
      </section>
    </main>
  );
}

function SignIn({
  api,
  store,
  notice,
  onSignedIn,
}: {
  api: StudioApi;
  store: SessionStore;
  notice: string | null;
  onSignedIn: (session: Session) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <SignInView
      notice={notice}
      error={error}
      busy={busy}
      onSubmit={(username, password) => {
        setBusy(true);
        setError(null);
        void signIn(api, store, username, password).then((answer) => {
          setBusy(false);
          if ("kind" in answer) setError(answer.text);
          else onSignedIn(answer);
        });
      }}
    />
  );
}

function Screen({ route }: { route: Route }) {
  switch (route.screen) {
    case "artifact":
      return <ArtifactScreen key={route.id} id={route.id} />;
    case "execution":
      return <ExecutionScreen key={route.id} id={route.id} />;
    case "launch":
      return (
        <LaunchScreen
          key={`${route.id}/${route.launch}`}
          id={route.id}
          launch={route.launch}
        />
      );
    case "step":
      return (
        <StepScreen
          key={`${route.flowRun}/${route.step}`}
          flowRun={route.flowRun}
          step={route.step}
        />
      );
    case "version":
      return (
        <VersionScreen
          key={`${route.flowRun}/${route.step}/${route.number}`}
          flowRun={route.flowRun}
          step={route.step}
          number={route.number}
        />
      );
    case "stage":
      return (
        <BoardScreen
          key={`${route.stage}/${route.section ?? ""}`}
          stage={route.stage}
          section={route.section}
        />
      );
    case "how-it-works":
      return <HowItWorksScreen />;
    case "artifacts":
      return <ArtifactsScreen filters={route.filters ?? allActive} />;
    default:
      return <HomeScreen />;
  }
}

/** The page's clock; one function, so memos and effects that take it stay put. */
const systemNow = () => Date.now();

export function App({
  api,
  storage,
  navigation = "",
  now = systemNow,
}: {
  api: StudioApi;
  storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
  /** The navigation file's text (specs/014-app-cycle-view/contracts/navigation.md). */
  navigation?: string;
  now?: () => number;
}) {
  const store = useMemo(() => sessionStore(storage, now), [storage, now]);
  const [session, setSession] = useState<Session | null>(() => store.read());
  const [theme, setTheme] = useState<"light" | "dark">(() => {
    const saved = storage.getItem("quatilo-theme");
    if (saved === "light" || saved === "dark") return saved;
    return window.matchMedia?.("(prefers-color-scheme: light)").matches
      ? "light"
      : "dark";
  });
  const [notice, setNotice] = useState<string | null>(null);
  const [signOutError, setSignOutError] = useState(false);
  const [hash, setHash] = useState(() => window.location.hash);
  const [live, setLiveState] = useState<Live | null>(null);
  useEffect(() => {
    const icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const source = icon?.dataset[theme];
    if (icon && source) icon.href = source;
  }, [theme]);
  useEffect(() => {
    const changed = () => setHash(window.location.hash);
    window.addEventListener("hashchange", changed);
    return () => window.removeEventListener("hashchange", changed);
  }, []);
  const go = useCallback((route: Route) => {
    window.location.hash = formatRoute(route);
  }, []);
  const signedOut = useCallback(() => {
    setSession(null);
    setSignOutError(false);
    setNotice("Your session ended. Sign in again.");
  }, []);
  const signedApi = useMemo(
    () => guarded(api, store, signedOut),
    [api, store, signedOut],
  );
  const setLive = useCallback((next: Live | null) => setLiveState(next), []);
  const cycle = useCycle(signedApi, session, navigation, hash);
  const route = parseRoute(hash);
  if (session === null)
    return (
      <UiRoot theme={theme}>
        <SignIn
          api={api}
          store={store}
          notice={notice}
          onSignedIn={(next) => {
            setSession(next);
            setNotice(null);
            if (route.screen === "sign-in") go({ screen: "home" });
          }}
        />
      </UiRoot>
    );
  return (
    <UiRoot theme={theme}>
      {signOutError ? <p role="alert">Could not sign out. Try again.</p> : null}
      <StudioContext.Provider
        value={{
          api: signedApi,
          session,
          go,
          signOut: () => {
            void signOut(api, store, session.token).then((ok) => {
              if (!ok) {
                setSignOutError(true);
                return;
              }
              setSession(null);
              setSignOutError(false);
              setNotice("You signed out.");
            });
          },
          live,
          setLive,
          now,
          cycle,
          toggleTheme: () => {
            const next = theme === "dark" ? "light" : "dark";
            storage.setItem("quatilo-theme", next);
            setTheme(next);
          },
        }}
      >
        <Screen route={route} />
      </StudioContext.Provider>
    </UiRoot>
  );
}

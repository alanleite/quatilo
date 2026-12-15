// The frame of every signed-in screen: sidebar, breadcrumb and the live
// indicator, from the copied AppShell. With a navigation file that matches
// the workspace, the sidebar lists its stages and its primary action; else
// today's sidebar.
import { type ReactNode, useEffect, useState } from "react";
import type { Artifact, Flows } from "../../domain/api.ts";
import { initials } from "../../domain/artifacts.ts";
import { board, canStartNew, sectionCounts } from "../../domain/cycle.ts";
import { liveLabel } from "../../domain/live.ts";
import type { Navigation } from "../../domain/navigation.ts";
import { refusalText } from "../../domain/refusal.ts";
import { formatRoute, type Route } from "../../domain/route.ts";
import { Brand } from "./brand.tsx";
import { FeedbackMessage } from "./kit/components.tsx";
import { Avatar, Button } from "./kit/elements.tsx";
import {
  AppShell,
  Breadcrumb,
  type NavItemProps,
  type NavSection,
} from "./kit/layout.tsx";
import { startFlow } from "./start.ts";
import { useStudio } from "./studio.tsx";

export type Crumb = Readonly<{ label: string; route?: Route }>;

/** Which sidebar entry the screen is: `home`, `artifacts`, `how-it-works`, `stage/<id>` or `stage/<id>/<section>`. */
export type Active = string;

export function LiveIndicator() {
  const { live, now } = useStudio();
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => setTick((t) => t + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  if (live === null) return null;
  const label = liveLabel(live, now());
  return (
    <span className={`app-live app-live--${label.tone}`} role="status">
      {label.text}
    </span>
  );
}

const counted = (label: string, count: number | null) => (
  <span className="app-nav">
    {label}
    {count === null ? null : <b>{count}</b>}
  </span>
);

/** The cycle's sidebar: Home, All artifacts, each stage, How it works. */
export function cycleSections(
  navigation: Navigation,
  flows: Flows,
  artifacts: readonly Artifact[] | null,
  active: Active,
  go: (route: Route) => void,
): NavSection[] {
  const item = (
    id: string,
    label: ReactNode,
    icon: string,
    route: Route,
  ): NavItemProps => ({
    id,
    label,
    icon,
    href: formatRoute(route),
    active: active === id,
    onSelect: () => go(route),
  });
  const sections =
    artifacts === null ? null : sectionCounts(navigation, artifacts);
  return [
    {
      id: "start",
      items: [
        item("home", "Home", "◎", { screen: "home" }),
        item("artifacts", "All artifacts", "▤", { screen: "artifacts" }),
      ],
    },
    ...navigation.stages.map((stage, index) => ({
      id: `stage-${stage.id}`,
      label: `${index + 1} · ${stage.label}`,
      items:
        stage.coming !== null
          ? [
              {
                id: `stage/${stage.id}`,
                label: <span className="app-nav app-nav--coming">Coming</span>,
                icon: "◌",
                disabled: true,
              },
            ]
          : [
              ...(stage.board.length > 0
                ? [
                    item(
                      `stage/${stage.id}`,
                      counted(
                        "Board",
                        artifacts === null
                          ? null
                          : board(
                              navigation,
                              stage,
                              flows,
                              artifacts,
                              () => "",
                            ).reduce((sum, c) => sum + c.cards.length, 0),
                      ),
                      "▦",
                      { screen: "stage", stage: stage.id, section: null },
                    ),
                  ]
                : []),
              ...stage.sections.map((section) =>
                item(
                  `stage/${stage.id}/${section.id}`,
                  counted(
                    section.label,
                    sections?.[`${stage.id}/${section.id}`] ?? null,
                  ),
                  "▤",
                  { screen: "stage", stage: stage.id, section: section.id },
                ),
              ),
            ],
    })),
    {
      id: "behind",
      label: "Behind the screens",
      items: [
        item("how-it-works", "How it works", "⌁", { screen: "how-it-works" }),
      ],
    },
  ];
}

export function Shell({
  crumbs,
  active = "artifacts",
  children,
}: {
  crumbs: readonly Crumb[];
  active?: Active;
  children: ReactNode;
}) {
  const { api, session, go, signOut, cycle, toggleTheme } = useStudio();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const resolved = cycle.resolved;
  const navigation = resolved?.mode === "cycle" ? resolved.navigation : null;
  const primary =
    navigation?.primaryAction &&
    cycle.flows &&
    canStartNew(cycle.flows, navigation.primaryAction)
      ? navigation.primaryAction
      : null;
  const sections: NavSection[] =
    resolved === null
      ? [
          {
            id: "loading",
            items: [
              {
                id: "loading",
                label: "Loading the flows…",
                icon: "◌",
                disabled: true,
              },
            ],
          },
        ]
      : navigation !== null && cycle.flows !== null
        ? cycleSections(navigation, cycle.flows, cycle.artifacts, active, go)
        : [
            {
              id: "work",
              label: "Work",
              items: [
                {
                  id: "home",
                  label: "Home",
                  icon: "◎",
                  href: formatRoute({ screen: "home" }),
                  active: active === "home",
                  onSelect: () => go({ screen: "home" }),
                },
                {
                  id: "artifacts",
                  label: "Artifacts",
                  icon: "▤",
                  href: formatRoute({ screen: "artifacts" }),
                  active: active === "artifacts",
                  onSelect: () => go({ screen: "artifacts" }),
                },
              ],
            },
          ];
  return (
    <AppShell
      brand={<Brand />}
      sidebarAction={
        primary ? (
          <span className="app-primary">
            <Button
              disabled={busy}
              onClick={() => {
                setBusy(true);
                setError(null);
                void startFlow(api, session.token, primary.flow, null).then(
                  (answer) => {
                    setBusy(false);
                    if ("kind" in answer) setError(refusalText(answer));
                    else go(answer);
                  },
                );
              }}
            >
              + {primary.label}
            </Button>
          </span>
        ) : null
      }
      sections={sections}
      footer={
        <>
          <Avatar initials={initials(session.username)} tone="purple" />
          <span>{session.username}</span>
        </>
      }
      breadcrumb={
        <Breadcrumb
          items={crumbs.map((crumb, index) => ({
            id: `c${index}`,
            label: crumb.label,
            ...(crumb.route
              ? {
                  href: formatRoute(crumb.route),
                  onSelect: () => crumb.route && go(crumb.route),
                }
              : {}),
          }))}
        />
      }
      topbarEnd={
        <span className="app-topbar-end">
          <LiveIndicator />
          <Button variant="quiet" onClick={toggleTheme}>
            Toggle theme
          </Button>
          <Button variant="quiet" onClick={signOut}>
            Sign out
          </Button>
        </span>
      }
    >
      {error ? (
        <div className="app-notice app-shell-notice">
          <FeedbackMessage title="Not started" text={error} />
        </div>
      ) : null}
      {children}
    </AppShell>
  );
}

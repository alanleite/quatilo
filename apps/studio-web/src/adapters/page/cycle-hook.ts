// The flows and artifacts the cycle's screens share, read again on each route
// change, the navigation they resolve, and the artifacts' titles for the
// signed-in account: one step read per artifact without a final title.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  type ApiRefusal,
  type Artifact,
  type Flows,
  isApiRefusal,
  type Session,
} from "../../domain/api.ts";
import {
  displayTitle,
  type TitleCache,
  titleOf,
  titlesFor,
  titlesToRead,
  withTitles,
} from "../../domain/cycle.ts";
import { resolveNavigation } from "../../domain/navigation.ts";
import type { StudioApi } from "../../ports.ts";
import { readSteps } from "./start.ts";
import type { Cycle } from "./studio.tsx";

type Answers = Readonly<{
  flows: Flows | null;
  artifacts: readonly Artifact[] | null;
  refusal: ApiRefusal | null;
}>;

const none: Answers = { flows: null, artifacts: null, refusal: null };

export function useCycle(
  api: StudioApi,
  session: Session | null,
  source: string,
  hash: string,
): Cycle {
  const [answers, setAnswers] = useState<Answers>(none);
  const [titles, setTitles] = useState<TitleCache | null>(null);
  // The titles already read, for the reads below without reading again when they fill.
  const known = useRef(titles);
  known.current = titles;
  const asked = useRef(0);
  const token = session?.token ?? null;
  const account = session?.username ?? null;

  const reload = useCallback(() => {
    asked.current += 1;
    if (token === null) return;
    const mine = asked.current;
    void Promise.all([api.flows(token), api.artifacts(token)]).then(
      ([flows, artifacts]) => {
        if (mine !== asked.current) return;
        setAnswers((before) => ({
          flows: isApiRefusal(flows) ? before.flows : flows,
          artifacts: isApiRefusal(artifacts) ? before.artifacts : artifacts,
          refusal: isApiRefusal(flows)
            ? flows
            : isApiRefusal(artifacts)
              ? artifacts
              : null,
        }));
      },
    );
  }, [api, token]);

  // Another account sees nothing the last one read.
  useEffect(() => {
    setAnswers(none);
    setTitles((before) =>
      account === null ? null : titlesFor(before, account),
    );
  }, [account]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: read again on each route change
  useEffect(() => {
    reload();
  }, [reload, hash]);

  const resolved = useMemo(
    () =>
      answers.flows === null ? null : resolveNavigation(source, answers.flows),
    [answers.flows, source],
  );

  useEffect(() => {
    if (
      account === null ||
      token === null ||
      resolved?.mode !== "cycle" ||
      answers.artifacts === null
    )
      return;
    const navigation = resolved.navigation;
    const field = navigation.title?.field ?? null;
    const cache = titlesFor(known.current, account);
    const wanted = titlesToRead(cache, navigation, answers.artifacts);
    if (wanted.length === 0) return;
    let current = true;
    void readSteps(api, token, wanted).then((reads) => {
      if (!current) return;
      setTitles((before) =>
        withTitles(
          titlesFor(before, account),
          reads.map((r) => ({
            artifact: r.candidate.artifact,
            read: r.step === null ? null : titleOf(r.step, field),
          })),
        ),
      );
    });
    return () => {
      current = false;
    };
  }, [api, token, account, resolved, answers.artifacts]);

  const title = useMemo(
    () =>
      displayTitle(
        titles !== null && titles.account === account ? titles : null,
      ),
    [titles, account],
  );

  return { ...answers, resolved, title, reload };
}

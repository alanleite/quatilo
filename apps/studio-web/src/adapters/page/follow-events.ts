import { isApiRefusal } from "../../domain/api.ts";
import {
  type EventState,
  emptyEvents,
  reduceArtifactEvent,
} from "../../domain/artifact-events.ts";
import type { StudioApi } from "../../ports.ts";

export async function followArtifactEvents(
  api: StudioApi,
  token: string,
  artifact: string,
  signal: AbortSignal,
  show: (state: EventState, status: string) => void,
  sleep: () => Promise<void>,
): Promise<void> {
  let current = emptyEvents;
  for (;;) {
    const history = await api.artifactEvents(token, artifact);
    if (signal.aborted) return;
    if (!isApiRefusal(history)) {
      current = history.events.reduce(reduceArtifactEvent, current);
      break;
    }
    if (history.status !== 0 && history.status < 500) {
      show(current, "Activity could not be loaded.");
      return;
    }
    show(current, "Activity disconnected; reconnecting…");
    await sleep();
    if (signal.aborted) return;
  }
  show(current, "");
  while (!signal.aborted) {
    try {
      for await (const event of api.artifactEventStream(
        token,
        artifact,
        current.position,
        signal,
      )) {
        if (isApiRefusal(event)) break;
        current = reduceArtifactEvent(current, event);
        if (!signal.aborted) show(current, "");
      }
    } catch {}
    if (!signal.aborted) {
      show(current, "Activity disconnected; reconnecting…");
      await sleep();
    }
  }
}

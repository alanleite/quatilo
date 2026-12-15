// A writing round, as the step screen and the artifact's journey show it:
// the version AI writes, the time it has run, refreshed every second, the
// Runner that took it and, quietly, a retry (spec 012, FR-007).
import { useEffect, useState } from "react";
import { runningFor, type WritingBanner } from "../../domain/step-page.ts";
import { FeedbackMessage } from "./kit/components.tsx";

export function Writing({ banner }: { banner: WritingBanner }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <FeedbackMessage
      title="AI is writing"
      text={banner.text}
      notes={[
        `${runningFor(banner.startedAt, now)} ${banner.runner}`,
        ...(banner.retry === null ? [] : [banner.retry]),
      ]}
    />
  );
}

export const externalProvider = (model: string): string | null =>
  model.startsWith("claude-agent/") ? "claude-agent" : null;

export const externalStep = (
  connected: boolean,
  result: "ready" | "pending" | "failed",
): "connect" | "list" | "ready" | "failed" =>
  result === "failed"
    ? "failed"
    : result === "ready"
      ? "ready"
      : connected
        ? "list"
        : "connect";

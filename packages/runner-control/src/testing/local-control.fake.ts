import type { LocalControl } from "../ports";

const listeners = new Map<
  string,
  {
    stop: (mode: "drain" | "force" | "hold") => void;
    status?: () => "active" | "drained" | "fenced";
  }
>();
const fences = new Map<string, string>();

export function createFakeLocalControl(): LocalControl {
  let held: string | null = null;
  return {
    async listen(path, stop, status) {
      if (held !== null || listeners.has(path)) return "unavailable";
      listeners.set(path, { stop, status });
      held = path;
      return "listening";
    },
    async request(path, action) {
      const listener = listeners.get(path);
      if (!listener) return "unavailable";
      if (action === "probe") return "ready";
      if (action === "status")
        return listener.status ? listener.status() : "unavailable";
      if (action === "hold" && !listener.status) return "unavailable";
      if (action === "hold" && !fences.has(path)) return "unavailable";
      if (action !== "drain" && action !== "force" && action !== "hold")
        return "unavailable";
      listener.stop(action);
      return action === "force" ? "cancelling" : "draining";
    },
    async pid(path) {
      return listeners.has(path) ? process.pid : null;
    },
    async fence(path, request) {
      if (request.action === "read") return fences.has(path) ? "held" : "clear";
      if (!/^[0-9a-f]{64}$/.test(request.token)) return "unavailable";
      if (request.action === "acquire") {
        if (fences.has(path)) return "unavailable";
        fences.set(path, request.token);
        return "held";
      }
      if (fences.get(path) !== request.token) return "unavailable";
      if (request.action === "check") return "held";
      fences.delete(path);
      return "clear";
    },
    async close() {
      if (held !== null) listeners.delete(held);
      held = null;
    },
  };
}

import type { LogFiles } from "../ports.ts";

export function createFakeLogFiles() {
  const texts = new Map<string, string>();
  const rotated: string[] = [];
  const logs: LogFiles = {
    async rotate(path, limit, keep) {
      const text = texts.get(path);
      if (text === undefined) return "missing";
      if (new TextEncoder().encode(text).length <= limit) return "kept";
      for (let generation = keep; generation > 1; generation--) {
        const copy = texts.get(`${path}.${generation - 1}`);
        if (copy !== undefined) texts.set(`${path}.${generation}`, copy);
      }
      texts.set(`${path}.1`, text);
      texts.set(path, "");
      rotated.push(path);
      return "rotated";
    },
  };
  return { logs, texts, rotated };
}

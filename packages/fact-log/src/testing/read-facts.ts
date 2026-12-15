import type { StoredFact } from "../domain/reader.ts";
import type { FactStore } from "../ports.ts";

export async function allFacts<Tx>(
  store: FactStore<Tx>,
): Promise<readonly StoredFact[]> {
  return store.transaction(async (tx) => {
    const facts: StoredFact[] = [];
    for (;;) {
      const next = await store.nextFact(tx, facts.at(-1)?.order ?? 0);
      if (!next) return { commit: false, result: facts };
      facts.push(next);
    }
  });
}

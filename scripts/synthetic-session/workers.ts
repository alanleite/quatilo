/** Integration workers, each with its own PostgreSQL: one per CPU, at most four. */
export const integrationWorkers = (cpus: number): number =>
  Math.max(1, Math.min(4, Math.floor(cpus)));

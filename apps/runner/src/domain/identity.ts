// Who a Runner process is (spec 006, FR-001 to FR-003, FR-007, FR-012): a
// name people read, from the configuration or the hostname, and an instance
// new at each start. The claimer the queue stores, the actor of every Runner
// fact and the labels of every run container are built from it.

export type RunnerIdentity = Readonly<{ name: string; instance: string }>;

export type RunnerCommand = "serve" | "run-step";

/** Who started a run container or a run folder. */
export type RunnerOwner = RunnerIdentity & Readonly<{ command: RunnerCommand }>;

/** A lowercase DNS label: letters, digits and hyphens, 1 to 63 characters. */
export const runnerNamePattern = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export const isRunnerName = (value: string): boolean =>
  runnerNamePattern.test(value);

const nameRule =
  "lowercase letters, digits and hyphens, 1 to 63 characters, starting and ending with a letter or digit";

/**
 * The Runner's name: the configured one, or the hostname's first label,
 * lowercased. Problems when neither gives a valid name.
 */
export function runnerName(
  configured: string | undefined,
  hostname: string,
): Readonly<{ name: string }> | Readonly<{ problems: readonly string[] }> {
  if (configured !== undefined)
    return isRunnerName(configured)
      ? { name: configured }
      : { problems: [`name: must be ${nameRule}`] };
  const label = (hostname.split(".")[0] ?? "").toLowerCase();
  return isRunnerName(label)
    ? { name: label }
    : {
        problems: [
          `name: the hostname "${hostname}" gives no valid name (${nameRule}); set name in the configuration`,
        ],
      };
}

/** What the Runner gives the queue as the claimer of an attempt. */
export const claimerOf = (identity: RunnerIdentity): string =>
  `${identity.name}/${identity.instance}`;

/** The identity behind a claimer the queue stored; null when it is not one. */
export function holderOf(claimer: string | null): RunnerIdentity | null {
  if (claimer === null) return null;
  const at = claimer.indexOf("/");
  if (at < 0) return null;
  const name = claimer.slice(0, at);
  const instance = claimer.slice(at + 1);
  return isRunnerName(name) && instance !== "" ? { name, instance } : null;
}

/** The actor of every fact this Runner records. */
export const actorOf = (
  name: string,
): Readonly<{ kind: "component"; id: string }> => ({
  kind: "component",
  id: `runner/${name}`,
});

export const labelKeys = {
  name: "quatilo.runner",
  instance: "quatilo.runner.instance",
  command: "quatilo.runner.command",
  run: "quatilo.run",
} as const;

/** The labels of a run container. */
export const ownerLabels = (
  owner: RunnerOwner,
  run: string,
): Readonly<Record<string, string>> => ({
  [labelKeys.name]: owner.name,
  [labelKeys.instance]: owner.instance,
  [labelKeys.command]: owner.command,
  [labelKeys.run]: run,
});

/** The labels every container an earlier `serve` of this name left carries (FR-010). */
export const leftoverLabels = (
  name: string,
): Readonly<Record<string, string>> => ({
  [labelKeys.name]: name,
  [labelKeys.command]: "serve",
});

/** Whether a run folder's marker names this owner's name and command. */
export const isLeftoverMarker = (
  marker: unknown,
  owner: Readonly<{ name: string; command: RunnerCommand }>,
): boolean => {
  if (typeof marker !== "object" || marker === null) return false;
  const m = marker as { name?: unknown; command?: unknown };
  return m.name === owner.name && m.command === owner.command;
};

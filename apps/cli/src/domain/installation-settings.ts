import { z } from "zod";

const absolute = z.string().refine(
  (path) =>
    path.startsWith("/") &&
    !path.includes("\0") &&
    path
      .slice(1)
      .split("/")
      .every((part) => part !== "" && part !== "." && part !== ".."),
);

export const releaseRepositoryName = z
  .string()
  .regex(/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/)
  .refine((value) =>
    value.split("/").every((part) => part !== "." && part !== ".."),
  );
/** Services an installation may run or leave off. */
export const optionalPrograms = ["studio-web"] as const;
export type OptionalProgram = (typeof optionalPrograms)[number];

/** Where an optional service listens: loopback or a wildcard address only. */
export const serviceHosts = ["127.0.0.1", "0.0.0.0", "::1", "::"] as const;

const addressSchema = z.strictObject({
  host: z.enum(serviceHosts),
  port: z.number().int().min(1).max(65535),
});
export type ServiceAddress = z.infer<typeof addressSchema>;

const settingsSchema = z.strictObject({
  version: z.literal(1),
  repository: releaseRepositoryName,
  /** The release channel `upgrade` follows; absent means stable, so only "test" is written. */
  channel: z.literal("test").optional(),
  workspace: absolute,
  credentials: absolute,
  manager: z.enum(["systemd", "launchd"]),
  domain: z.string().optional(),
  services: z
    .array(
      z.strictObject({
        program: z.enum([
          "studio",
          "orchestrator",
          "runner",
          "studio-web",
          "dashboard",
        ]),
        unit: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.:@-]*$/),
        definition: absolute.optional(),
        definitionDigest: z
          .string()
          .regex(/^[0-9a-f]{64}$/)
          .optional(),
      }),
    )
    .min(1),
  runnerConfig: absolute.optional(),
  runnerControl: absolute.optional(),
  studioUrl: z.string().url().optional(),
  healthUrls: z.array(z.string().url()),
  extraPaths: z.array(absolute),
  /** Each optional service's address, kept while the service is off. */
  addresses: z
    .strictObject({ "studio-web": addressSchema.optional() })
    .optional(),
  logRotation: z
    .strictObject({
      unit: z.string().regex(/^quatilo-[0-9a-f]{12}-log-rotation$/),
      definition: absolute,
      definitionDigest: z.string().regex(/^[0-9a-f]{64}$/),
    })
    .optional(),
});

export type InstallationSettings = z.infer<typeof settingsSchema>;
export type ServiceCommand = Readonly<{
  program: InstallationSettings["services"][number]["program"];
  args: readonly string[];
  env: Readonly<Record<string, string>>;
}>;

export function parseInstallationSettings(
  raw: unknown,
): InstallationSettings | null {
  const result = settingsSchema.safeParse(raw);
  if (!result.success) return null;
  const value = result.data;
  const programs = value.services.map((service) => service.program);
  const units = value.services.map((service) => service.unit);
  if (
    new Set(programs).size !== programs.length ||
    new Set(units).size !== units.length ||
    (programs.includes("runner") &&
      (!value.runnerConfig || !value.runnerControl)) ||
    (!programs.includes("runner") &&
      (value.runnerConfig || value.runnerControl)) ||
    (programs.includes("studio-web") && !value.studioUrl) ||
    (value.manager === "systemd" &&
      (value.domain !== undefined ||
        value.logRotation !== undefined ||
        value.services.some(
          (service) =>
            !service.unit.endsWith(".service") ||
            service.definition !== undefined,
        ))) ||
    (value.manager === "launchd" &&
      (!value.domain || value.services.some((service) => !service.definition)))
  )
    return null;
  for (const address of [
    ...value.healthUrls,
    ...(value.studioUrl ? [value.studioUrl] : []),
  ]) {
    const url = new URL(address);
    if (
      !["http:", "https:"].includes(url.protocol) ||
      !["127.0.0.1", "[::1]", "localhost"].includes(url.hostname) ||
      url.username ||
      url.password ||
      url.hash
    )
      return null;
  }
  return value;
}

type Program = InstallationSettings["services"][number]["program"];
type ServiceEntry = InstallationSettings["services"][number];

/**
 * Whether the installation runs a service: it does exactly when the service is
 * among its recorded services. Settings written before services could be
 * turned off list the Studio web app, so it is on for them.
 */
export const serviceOn = (
  settings: InstallationSettings,
  program: Program,
): boolean => settings.services.some((entry) => entry.program === program);

/** The recorded address of an optional service, on or off; null when none is recorded. */
export const serviceAddress = (
  settings: InstallationSettings,
  program: OptionalProgram,
): ServiceAddress | null => settings.addresses?.[program] ?? null;

/** The local URL that checks a service listening on `address`. */
export const healthUrl = (address: ServiceAddress): string =>
  `http://${address.host.includes(":") ? "[::1]" : "127.0.0.1"}:${address.port}/`;

/** The address in a registered service's `--host` and `--port` arguments. */
export function addressFromArgs(
  args: readonly string[],
): ServiceAddress | null {
  const value = (name: string) => {
    const at = args.indexOf(name);
    return at >= 0 && args.indexOf(name, at + 1) < 0 ? args[at + 1] : undefined;
  };
  return (
    addressSchema.safeParse({
      host: value("--host"),
      port: Number(value("--port")),
    }).data ?? null
  );
}

/** The settings with a service off: unlisted, unchecked, its address kept. */
export const withoutService = (
  settings: InstallationSettings,
  program: OptionalProgram,
  address: ServiceAddress,
): InstallationSettings => ({
  ...settings,
  services: settings.services.filter((entry) => entry.program !== program),
  healthUrls: settings.healthUrls.filter((url) => url !== healthUrl(address)),
  addresses: { ...settings.addresses, [program]: address },
});

/** The settings with a registered service on at `address`. */
export const withService = (
  settings: InstallationSettings,
  entry: ServiceEntry & Readonly<{ program: OptionalProgram }>,
  address: ServiceAddress,
): InstallationSettings => ({
  ...settings,
  services: [
    ...settings.services.filter((other) => other.program !== entry.program),
    entry,
  ],
  healthUrls: [
    ...settings.healthUrls.filter((url) => url !== healthUrl(address)),
    healthUrl(address),
  ],
  addresses: { ...settings.addresses, [entry.program]: address },
});

/** The units the supervisor stops and starts around the Runner, as recorded. */
export const managedUnits = (
  settings: InstallationSettings,
): readonly ServiceEntry[] =>
  settings.services.filter((entry) => entry.program !== "runner");

/** What a health probe checks, as recorded: each URL, and Studio's sign-in barrier when it runs. */
export const healthChecks = (
  settings: InstallationSettings,
): readonly Readonly<{ address: string; unauthorized: boolean }>[] => [
  ...settings.healthUrls.map((address) => ({ address, unauthorized: false })),
  ...(settings.studioUrl && serviceOn(settings, "studio")
    ? [
        {
          address: `${settings.studioUrl.replace(/\/$/, "")}/catalog`,
          unauthorized: true,
        },
      ]
    : []),
];

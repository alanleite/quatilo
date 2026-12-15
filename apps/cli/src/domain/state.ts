// What `quatilo up` keeps in its data folder, and what it derives from it:
// the container's name, the database URLs of each user and the Runner's
// configuration (specs/007-studio/research.md R11).
import { z } from "zod";

/** OpenCode's official image by digest, the one `bun run runner:image` pulls. */
export const sessionImage =
  "ghcr.io/anomalyco/opencode@sha256:43f16071bfdb76c734c30d9b93d56cbfd6702846f821ac28ada5d2dc386ba15a";

export const postgresImage = "postgres:17.6";

const secret = z.string().regex(/^[0-9a-f]{32,}$/);

const stateSchema = z.strictObject({
  version: z.literal(1),
  id: z.string().regex(/^[0-9a-f]{12}$/),
  workspace: z.string().min(1),
  credentials: z.string().min(1),
  port: z.number().int().positive(),
  databasePort: z.number().int().positive(),
  passwords: z.strictObject({
    superuser: secret,
    studio: secret,
    components: secret,
    /** Absent in a data folder an earlier version made; its dashboard user then cannot log in. */
    dashboard: secret.optional(),
  }),
});

export type State = z.infer<typeof stateSchema>;

export const parseState = (raw: unknown): State | null => {
  const parsed = stateSchema.safeParse(raw);
  return parsed.success ? parsed.data : null;
};

/** The state of an `up`: kept from an earlier one, with this run's folders and ports. */
export function nextState(
  previous: State | null,
  input: Readonly<{
    workspace: string;
    credentials: string;
    port: number;
    databasePort: number;
    id: string;
    passwords: State["passwords"];
  }>,
): State {
  return {
    version: 1,
    id: previous?.id ?? input.id,
    workspace: input.workspace,
    credentials: input.credentials,
    port: input.port,
    databasePort: input.databasePort,
    passwords: previous?.passwords ?? input.passwords,
  };
}

/** The PostgreSQL container and its volume share one name, from the data folder's id. */
export const containerName = (state: State) => `quatilo-up-${state.id}`;

/** The private file in the data folder that holds the PostgreSQL superuser's password. */
export const postgresPasswordFile = "postgres-password";

/** Where the container reads that file, named by `POSTGRES_PASSWORD_FILE`. */
export const postgresPasswordTarget = "/run/secrets/postgres-password";

const inspectedSchema = z.tuple([
  z.object({
    Image: z.string().min(1),
    Config: z.object({ Env: z.array(z.string()).nullable() }),
    Mounts: z
      .array(
        z.object({
          Type: z.string(),
          Source: z.string(),
          Destination: z.string(),
          RW: z.boolean(),
        }),
      )
      .nullable(),
  }),
]);

/**
 * What `docker container inspect` says of a PostgreSQL container: its image
 * ID and the host file of its password when it reads it from a read-only
 * bind mount named by `POSTGRES_PASSWORD_FILE` and has no `POSTGRES_PASSWORD`.
 * Null for anything else Docker printed.
 */
export function postgresSetupOf(
  inspected: unknown,
): Readonly<{ image: string; passwordFile: string | null }> | null {
  const parsed = inspectedSchema.safeParse(inspected);
  if (!parsed.success) return null;
  const [container] = parsed.data;
  const env = container.Config.Env ?? [];
  const mount = (container.Mounts ?? []).find(
    (entry) =>
      entry.Type === "bind" &&
      entry.Destination === postgresPasswordTarget &&
      !entry.RW,
  );
  const readsFile =
    env.includes(`POSTGRES_PASSWORD_FILE=${postgresPasswordTarget}`) &&
    !env.some((entry) => entry.startsWith("POSTGRES_PASSWORD=")) &&
    mount !== undefined;
  return {
    image: container.Image,
    passwordFile: readsFile ? mount.Source : null,
  };
}

/**
 * The `docker run` arguments of the PostgreSQL container, or null for a
 * password file path a bind mount cannot name safely. No argument carries a
 * password: the official image reads it from the read-only file.
 */
export function postgresRunArguments(
  input: Readonly<{
    name: string;
    image: string;
    port: number;
    passwordFile: string;
    persistent?: boolean;
  }>,
): readonly string[] | null {
  if (
    !input.passwordFile.startsWith("/") ||
    [...input.passwordFile].some(
      (character) => character.charCodeAt(0) < 32 || `,"'`.includes(character),
    )
  )
    return null;
  return [
    "run",
    "--detach",
    "--name",
    input.name,
    ...(input.persistent ? ["--restart", "unless-stopped"] : []),
    "--env",
    "POSTGRES_USER=quatilo",
    "--env",
    `POSTGRES_PASSWORD_FILE=${postgresPasswordTarget}`,
    "--env",
    "POSTGRES_DB=quatilo",
    "--mount",
    `type=bind,source=${input.passwordFile},target=${postgresPasswordTarget},readonly`,
    "--publish",
    `127.0.0.1:${input.port}:5432`,
    "--volume",
    `${input.name}:/var/lib/postgresql/data`,
    input.image,
  ];
}

export const databaseUrl = (
  state: State,
  user: "superuser" | "studio" | "components" | "dashboard",
) => {
  const name = {
    superuser: "quatilo",
    studio: "quatilo_studio",
    components: "quatilo_components",
    dashboard: "quatilo_dashboard",
  }[user];
  const password = state.passwords[user];
  if (password === undefined)
    throw new Error(`the data folder keeps no password for ${name}`);
  return `postgresql://${name}:${password}@127.0.0.1:${state.databasePort}/quatilo`;
};

/** The passwords schema preparation creates its users with. */
export const databasePasswords = (state: State) => ({
  QUATILO_STUDIO_PASSWORD: state.passwords.studio,
  QUATILO_COMPONENTS_PASSWORD: state.passwords.components,
  ...(state.passwords.dashboard === undefined
    ? {}
    : { QUATILO_DASHBOARD_PASSWORD: state.passwords.dashboard }),
});

/** The Runner's configuration: the pinned image, the data folder's runs folder and the credentials. */
export const runnerConfig = (
  state: State,
  runsFolder: string,
  code?: ReturnType<typeof runnerCode>,
  previewHost?: string,
) => ({
  name: containerName(state),
  image: sessionImage,
  runsFolder,
  credentialsFolder: state.credentials,
  ...(code === undefined ? {} : { code }),
  ...(previewHost === undefined ? {} : { previewHost }),
});

export type CodeSettings = Readonly<{
  auth: Extract<
    ReturnType<typeof codeAuthentication>,
    { kind: "app" | "token" }
  >;
  apiUrl: string | undefined;
}>;

export type RunnerSettings = CodeSettings | Readonly<{ previewHost: string }>;

export function runnerCode(
  auth: CodeSettings["auth"],
  paths: Readonly<{ tokenFile: string; cacheFolder: string }>,
  apiUrl: string | undefined,
) {
  return {
    ...(auth.kind === "token"
      ? { tokenFile: paths.tokenFile }
      : { app: auth.app }),
    cacheFolder: paths.cacheFolder,
    ...(apiUrl === undefined ? {} : { apiUrl }),
  };
}

export function configuredRunner(
  current: unknown,
  settings: RunnerSettings,
  root: string,
  tokenName: string,
) {
  if (!current || typeof current !== "object" || Array.isArray(current))
    return null;
  const base = current as Readonly<Record<string, unknown>>;
  if ("previewHost" in settings)
    return {
      config: { ...base, previewHost: settings.previewHost },
      makeCache: false as const,
    };
  const previous = base.code;
  const defaultCache = `${root}/code-cache`;
  const cacheFolder =
    previous &&
    typeof previous === "object" &&
    "cacheFolder" in previous &&
    typeof previous.cacheFolder === "string"
      ? previous.cacheFolder
      : defaultCache;
  const tokenFile = `${root}/${tokenName}`;
  const code = runnerCode(
    settings.auth,
    { tokenFile, cacheFolder },
    settings.apiUrl,
  );
  const config: Readonly<Record<string, unknown>> = { ...base, code };
  return {
    config,
    cacheFolder,
    makeCache: cacheFolder === defaultCache,
  };
}

export const inactiveCodeToken = (name: string, active: string | undefined) =>
  /^code-token(?:-[0-9a-f]{32})?$/.test(name) && name !== active;

export function codeAuthentication(text: string | null):
  | { kind: "none" }
  | { kind: "invalid" }
  | { kind: "token"; token: string }
  | {
      kind: "app";
      app: { appId: string; installationId: string; privateKeyFile: string };
    } {
  const values = Object.fromEntries(
    (text ?? "").split(/\r?\n/).flatMap((line) => {
      const trimmed = line.trim();
      if (trimmed.startsWith("#")) return [];
      const at = trimmed.indexOf("=");
      if (at <= 0) return [];
      const name = trimmed.slice(0, at).trim();
      const value = trimmed.slice(at + 1).trim();
      return [
        [
          name,
          value.length >= 2 &&
          (value[0] === "'" || value[0] === '"') &&
          value.at(-1) === value[0]
            ? value.slice(1, -1)
            : value,
        ],
      ];
    }),
  );
  const token = values.QUATILO_GITHUB_TOKEN ?? "";
  const appId = values.QUATILO_GITHUB_APP_ID ?? "";
  const installationId = values.QUATILO_GITHUB_INSTALLATION_ID ?? "";
  const privateKeyFile = values.QUATILO_GITHUB_PRIVATE_KEY_FILE ?? "";
  const hasApp = [
    "QUATILO_GITHUB_APP_ID",
    "QUATILO_GITHUB_INSTALLATION_ID",
    "QUATILO_GITHUB_PRIVATE_KEY_FILE",
  ].some((key) => key in values);
  if (hasApp) {
    if (
      "QUATILO_GITHUB_TOKEN" in values ||
      !/^\d+$/.test(appId) ||
      !/^\d+$/.test(installationId) ||
      !privateKeyFile.startsWith("/") ||
      privateKeyFile.includes(",")
    )
      return { kind: "invalid" };
    return { kind: "app", app: { appId, installationId, privateKeyFile } };
  }
  return token ? { kind: "token", token } : { kind: "none" };
}

export function codeApiUrl(options: unknown): string | undefined {
  if (options === null) return undefined;
  if (typeof options !== "object" || options === null || Array.isArray(options))
    throw new Error("orchestrator.yaml is not an object");
  const host = (options as Record<string, unknown>).codeHost;
  if (host === undefined) return undefined;
  if (typeof host !== "object" || host === null || Array.isArray(host))
    throw new Error("orchestrator.yaml codeHost is not an object");
  const url = (host as Record<string, unknown>).apiUrl;
  if (url === undefined) return undefined;
  if (typeof url !== "string")
    throw new Error("orchestrator.yaml codeHost.apiUrl is not a URL");
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:")
    throw new Error("orchestrator.yaml codeHost.apiUrl is not an HTTP URL");
  return url;
}

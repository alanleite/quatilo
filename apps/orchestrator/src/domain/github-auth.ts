export type GitHubAuthentication =
  | Readonly<{ kind: "none" }>
  | Readonly<{ kind: "invalid" }>
  | Readonly<{ kind: "token"; token: string }>
  | Readonly<{
      kind: "app";
      app: Readonly<{
        appId: string;
        installationId: string;
        privateKeyFile: string;
      }>;
    }>;

export function githubAuthentication(
  env: Readonly<Record<string, string>>,
): GitHubAuthentication {
  const token = env.QUATILO_GITHUB_TOKEN ?? "";
  const appId = env.QUATILO_GITHUB_APP_ID ?? "";
  const installationId = env.QUATILO_GITHUB_INSTALLATION_ID ?? "";
  const privateKeyFile = env.QUATILO_GITHUB_PRIVATE_KEY_FILE ?? "";
  const hasApp = [
    "QUATILO_GITHUB_APP_ID",
    "QUATILO_GITHUB_INSTALLATION_ID",
    "QUATILO_GITHUB_PRIVATE_KEY_FILE",
  ].some((name) => name in env);
  if (hasApp) {
    if (
      "QUATILO_GITHUB_TOKEN" in env ||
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

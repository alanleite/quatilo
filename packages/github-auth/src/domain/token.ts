export type TokenAnswer =
  | Readonly<{ token: string }>
  | Readonly<{ failed: string }>;

export const authenticationFailure = (): TokenAnswer => ({
  failed: "GitHub App authentication failed",
});

export function trustedApi(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.username || url.password || url.search || url.hash) return false;
    if (url.hostname === "api.github.com")
      return url.protocol === "https:" && !url.port && url.pathname === "/";
    return (
      ["127.0.0.1", "localhost", "[::1]"].includes(url.hostname) &&
      (url.protocol === "http:" || url.protocol === "https:") &&
      url.pathname === "/"
    );
  } catch {
    return false;
  }
}

export function trustedRepository(value: string): boolean {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      url.hostname === "github.com" &&
      url.port === "" &&
      url.username === "" &&
      url.password === "" &&
      url.search === "" &&
      url.hash === ""
    );
  } catch {
    return false;
  }
}

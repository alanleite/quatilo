// Builds the page (src/adapters/page/main.tsx) with its CSS when the server
// starts, as the dashboard does: no build output in the repository.

export type Bundle = Readonly<{ js: string; css: string; html: string }>;

const page = new URL("./page/", import.meta.url);

export async function buildPage(
  metafile?: string,
): Promise<Bundle | readonly string[]> {
  const embedded = Bun.embeddedFiles.find(
    (file) => "name" in file && file.name === "quatilo-studio-web-bundle.json",
  );
  if (embedded) {
    try {
      const data: unknown = JSON.parse(await embedded.text());
      if (
        typeof data === "object" &&
        data !== null &&
        "js" in data &&
        typeof data.js === "string" &&
        "css" in data &&
        typeof data.css === "string" &&
        "html" in data &&
        typeof data.html === "string"
      )
        return { js: data.js, css: data.css, html: data.html };
    } catch {
      return ["the embedded page is invalid"];
    }
    return ["the embedded page is invalid"];
  }
  const built = await Bun.build({
    entrypoints: [new URL("main.tsx", page).pathname],
    target: "browser",
    minify: true,
    metafile: metafile !== undefined,
    define: { "process.env.NODE_ENV": JSON.stringify("production") },
  });
  if (!built.success)
    return built.logs.map((log) => String(log.message ?? log));
  if (metafile) {
    if (!built.metafile) return ["the page built no metafile"];
    await Bun.write(metafile, JSON.stringify(built.metafile));
  }
  const js = await built.outputs.find((o) => o.kind === "entry-point")?.text();
  const css =
    (await built.outputs.find((o) => o.path.endsWith(".css"))?.text()) ?? "";
  if (js === undefined) return ["the page built no script"];
  const font = Buffer.from(
    await Bun.file(
      new URL("fonts/geist-latin-wght-normal.woff2", page),
    ).arrayBuffer(),
  ).toString("base64");
  const fontLicense = await Bun.file(new URL("fonts/LICENSE", page)).text();
  const icon = await Bun.file(new URL("icone-quati.svg", page)).text();
  const favicon = (color: string) =>
    `data:image/svg+xml,${encodeURIComponent(icon.replace("<title>", `<style>svg{color:${color}}</style><title>`))}`;
  const html = (await Bun.file(new URL("page.html", page)).text()).replace(
    "<!--favicon-->",
    `<link rel="icon" type="image/svg+xml" href="${favicon("#6b4630")}" data-light="${favicon("#6b4630")}" data-dark="${favicon("#e0bda6")}">`,
  );
  return {
    js,
    css: `/*! ${fontLicense} */\n@font-face{font-family:Geist;src:url(data:font/woff2;base64,${font}) format("woff2");font-style:normal;font-weight:100 900;font-display:swap}${css}`,
    html,
  };
}

const inline = (text: string, tag: "script" | "style") =>
  text.replaceAll(`</${tag}`, `<\\/${tag}`);

/** The page linked to /app.js and /app.css. */
export const linkedPage = (bundle: Bundle): string =>
  bundle.html
    .replace("<!--style-->", '<link rel="stylesheet" href="/app.css">')
    .replace("<!--script-->", '<script type="module" src="/app.js"></script>');

/** One file with the script and styles inline and the relay switched on, for a browser with no network. */
export const standalonePage = (bundle: Bundle): string =>
  bundle.html
    .replace(
      "<!--style-->",
      () => `<style>${inline(bundle.css, "style")}</style>`,
    )
    .replace(
      "<!--script-->",
      () =>
        `<script>window.__QUATILO_RELAY__=true</script><script type="module">${inline(bundle.js, "script")}</script>`,
    );

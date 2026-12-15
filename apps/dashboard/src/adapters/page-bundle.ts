import { dirname, join } from "node:path";

const page = new URL("./page/", import.meta.url);

async function clientScript(metafile?: string): Promise<string> {
  const built = await Bun.build({
    entrypoints: [new URL("client.ts", page).pathname],
    target: "browser",
    format: "iife",
    minify: true,
    metafile: metafile !== undefined,
  });
  const [output] = built.outputs;
  if (!built.success || !output)
    throw new Error(
      `the dashboard page script did not build: ${built.logs.map(String).join("; ")}`,
    );
  if (metafile) {
    if (!built.metafile) throw new Error("the dashboard built no metafile");
    await Bun.write(metafile, JSON.stringify(built.metafile));
  }
  return (await output.text()).replaceAll("</script", "<\\/script");
}

async function fontFaces(): Promise<string> {
  const face = async (family: string, specifier: string) => {
    try {
      const path = Bun.resolveSync(specifier, import.meta.dir);
      const data = Buffer.from(await Bun.file(path).arrayBuffer()).toString(
        "base64",
      );
      const license = await Bun.file(
        join(dirname(path), "..", "LICENSE"),
      ).text();
      return `/*! ${license} */\n@font-face{font-family:"${family}";font-style:normal;font-display:swap;font-weight:100 900;src:url(data:font/woff2;base64,${data}) format("woff2")}`;
    } catch {
      return "";
    }
  };
  return (
    await Promise.all([
      face(
        "Geist Variable",
        "@fontsource-variable/geist/files/geist-latin-wght-normal.woff2",
      ),
      face(
        "JetBrains Mono Variable",
        "@fontsource-variable/jetbrains-mono/files/jetbrains-mono-latin-wght-normal.woff2",
      ),
    ])
  ).join("");
}

export async function buildDashboardPage(metafile?: string): Promise<string> {
  const fonts = await fontFaces();
  return (await Bun.file(new URL("page.html", page)).text())
    .replace("/*fonts*/", () => fonts)
    .replace(
      "<!--client-->",
      `<script>${await clientScript(metafile)}</script>`,
    );
}

export async function dashboardPage(): Promise<string> {
  const embedded = Bun.embeddedFiles.find(
    (file) => "name" in file && file.name === "quatilo-dashboard-page.html",
  );
  return embedded ? embedded.text() : buildDashboardPage();
}

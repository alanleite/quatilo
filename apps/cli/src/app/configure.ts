import {
  codeApiUrl,
  codeAuthentication,
  type RunnerSettings,
} from "../domain/state";
import type { Files } from "../ports";

export async function configureRunner(
  ports: Readonly<{
    files: Pick<Files, "readText" | "readYaml">;
    save: (settings: RunnerSettings) => Promise<readonly string[]>;
    restart: () => Promise<boolean>;
    clean: () => Promise<void>;
    report: (message: string) => void;
  }>,
  workspace: string,
  previewHost?: string,
): Promise<number> {
  let settings: RunnerSettings;
  if (previewHost !== undefined) {
    settings = { previewHost };
  } else {
    const auth = codeAuthentication(
      await ports.files.readText(`${workspace}/.env`),
    );
    if (auth.kind === "none" || auth.kind === "invalid") {
      ports.report(
        "Set one complete code host credential in the workspace's .env",
      );
      return 2;
    }
    try {
      const apiUrl = codeApiUrl(
        await ports.files.readYaml(`${workspace}/orchestrator.yaml`),
      );
      settings = { auth, apiUrl };
    } catch {
      ports.report(
        "The code host API URL in orchestrator.yaml could not be read or validated",
      );
      return 2;
    }
  }
  const problems = await ports.save(settings);
  if (problems.length) {
    problems.forEach(ports.report);
    return 2;
  }
  if (!(await ports.restart().catch(() => false))) {
    ports.report(
      "Runner configuration was saved, but the restart could not be verified; run configure again after checking the Runner service",
    );
    return 1;
  }
  if ("auth" in settings) await ports.clean();
  const label =
    "auth" in settings ? "code host configuration" : "preview address";
  ports.report(`Runner ${label} saved and Runner restarted`);
  return 0;
}

import { createDiskDeployStore } from "./adapters/deploy-store.ts";
import { createDeploy } from "./app/invoke.ts";

export default async function plugin(
  request: Parameters<ReturnType<typeof createDeploy>>[0],
) {
  if (request.operation === "manifest") return { ...request, data: null };
  const folder = process.env.DEPLOY_STATE_DIR;
  if (!folder) throw new Error("missing deploy state directory");
  return createDeploy(createDiskDeployStore(folder), {
    now: () => new Date().toISOString(),
  })(request);
}

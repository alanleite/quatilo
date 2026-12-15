import { createDeploy, createMockDeployService } from "@quatilo/deploy-plugin";
import { createMockService } from "./adapters/mock-service.ts";

export default async function plugin(
  request: Parameters<ReturnType<typeof createDeploy>>[0],
) {
  if (request.operation === "manifest") return { ...request, data: null };
  const folder = process.env.DEPLOY_STATE_DIR;
  if (!folder) throw new Error("missing mock service state directory");
  return createDeploy(createMockDeployService(createMockService(folder)), {
    now: () => new Date().toISOString(),
  })(request);
}

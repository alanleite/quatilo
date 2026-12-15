import { createMockService } from "./adapters/mock-service";

export default async function plugin(request: unknown) {
  if ((request as { operation?: string }).operation === "manifest")
    return { ...(request as object), data: null };
  return createMockService(process.env.QUATILO_FLAGS_MOCK_STATE ?? "", () =>
    new Date().toISOString(),
  )(request);
}

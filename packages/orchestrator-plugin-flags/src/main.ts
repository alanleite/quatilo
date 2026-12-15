import { createDiskFlags } from "./adapters/flags-disk";

export default async function plugin(request: unknown) {
  if ((request as { operation?: string }).operation === "manifest")
    return { ...(request as object), data: null };
  return createDiskFlags(process.env.QUATILO_FLAGS_STATE ?? "", () =>
    new Date().toISOString(),
  )(request);
}

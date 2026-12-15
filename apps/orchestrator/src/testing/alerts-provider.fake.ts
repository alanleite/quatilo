import type { PluginInvocation } from "../domain/capability-plugins.ts";

export function createFakeAlertsProvider(now: string) {
  const operations = new Map<
    string,
    { alertId: string; operationId: string; message: string }
  >();
  return async (request: PluginInvocation) => {
    const data = request.data as {
      alertId: string;
      operationId: string;
      message?: string;
    };
    const previous = operations.get(data.operationId);
    if (request.operation === "send") {
      if (
        previous &&
        (previous.alertId !== data.alertId || previous.message !== data.message)
      )
        throw new Error("conflicting operation");
      if (!previous && data.message)
        operations.set(data.operationId, {
          alertId: data.alertId,
          operationId: data.operationId,
          message: data.message,
        });
    }
    const record = operations.get(data.operationId);
    return {
      capability: "alerts",
      version: 1,
      operation: request.operation,
      data: {
        alertId: data.alertId,
        operationId: data.operationId,
        state: record?.alertId === data.alertId ? "sent" : "unknown",
        observedAt: now,
      },
    };
  };
}

import { appendFile, mkdir, readFile, rmdir } from "node:fs/promises";
import { join } from "node:path";

async function mockService(operation, input, folder) {
  const lock = join(folder, "service.lock");
  await mkdir(lock);
  try {
    const log = join(folder, "service.log");
    let content = "";
    try {
      content = await readFile(log, "utf8");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
    if (content && !content.endsWith("\n"))
      throw new Error("incomplete mock service state");
    const events = content
      ? content
          .trimEnd()
          .split("\n")
          .map((line) => JSON.parse(line))
      : [];
    if (
      events.some(
        (event) =>
          typeof event.alertId !== "string" ||
          !event.alertId ||
          typeof event.operationId !== "string" ||
          !event.operationId ||
          typeof event.message !== "string" ||
          !event.message,
      )
    )
      throw new Error("invalid mock service state");
    if (
      new Set(events.map((event) => event.operationId)).size !== events.length
    )
      throw new Error("duplicate mock service operation");
    const record = events.find(
      (event) => event.operationId === input.operationId,
    );
    if (operation === "send") {
      if (
        record &&
        (record.alertId !== input.alertId || record.message !== input.message)
      )
        throw new Error("conflicting operation");
      if (!record) await appendFile(log, `${JSON.stringify(input)}\n`);
    }
    return record?.alertId === input.alertId ||
      (operation === "send" && !record)
      ? "sent"
      : "unknown";
  } finally {
    await rmdir(lock);
  }
}

export default async function plugin(request) {
  if (request.operation === "manifest") return { ...request, data: null };
  const folder = process.env.ALERTS_PATH;
  const observedAt = process.env.ALERTS_TIME;
  if (!folder || !observedAt || !Number.isFinite(Date.parse(observedAt)))
    throw new Error("invalid mock configuration");
  const state = await mockService(request.operation, request.data, folder);
  return {
    ...request,
    data: {
      alertId: request.data.alertId,
      operationId: request.data.operationId,
      state,
      observedAt,
    },
  };
}

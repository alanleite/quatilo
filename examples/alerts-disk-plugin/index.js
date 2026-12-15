import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

export default async function plugin(request) {
  if (request.operation === "manifest") return { ...request, data: null };
  const { alertId, operationId, message } = request.data;
  const folder = process.env.ALERTS_PATH;
  const observedAt = process.env.ALERTS_TIME;
  if (!folder || !observedAt || !Number.isFinite(Date.parse(observedAt)))
    throw new Error("invalid simulation configuration");
  const name = createHash("sha256").update(operationId).digest("hex");
  const target = join(folder, name);
  if (request.operation === "send") {
    try {
      await writeFile(
        target,
        JSON.stringify({ alertId, operationId, message }),
        {
          flag: "wx",
        },
      );
    } catch (error) {
      if (error.code !== "EEXIST") throw error;
    }
  }
  let record;
  try {
    record = JSON.parse(await readFile(target, "utf8"));
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const matches =
    record?.alertId === alertId &&
    record?.operationId === operationId &&
    (request.operation !== "send" || record?.message === message);
  if (
    record &&
    (typeof record.alertId !== "string" ||
      !record.alertId ||
      typeof record.operationId !== "string" ||
      !record.operationId ||
      typeof record.message !== "string" ||
      !record.message)
  )
    throw new Error("invalid simulation record");
  if (request.operation === "send" && record && !matches)
    throw new Error("conflicting operation");
  return {
    ...request,
    data: {
      alertId,
      operationId,
      state: matches ? "sent" : "unknown",
      observedAt,
    },
  };
}

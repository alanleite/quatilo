import { mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { capabilityRequests } from "@quatilo/contracts";
import { serviceRequest } from "../domain/service";

export function createMockService(
  folder: string,
  now: () => string,
  inventory?: readonly { flag: string; environment: string }[],
) {
  return async (request: unknown) => {
    if (!isAbsolute(folder))
      throw new Error("mock state folder must be absolute");
    await mkdir(folder, { recursive: true });
    const lock = join(folder, "service-lock");
    await mkdir(lock);
    try {
      const file = join(folder, "service.json");
      const text = await readFile(file, "utf8").catch(
        (error: { code?: string }) => {
          if (error.code === "ENOENT") return '{"operations":[]}';
          throw error;
        },
      );
      const document: unknown = JSON.parse(text);
      if (
        typeof document !== "object" ||
        document === null ||
        !("operations" in document) ||
        !Array.isArray(document.operations)
      )
        throw new Error("invalid mock service state");
      const operations = document.operations.map((item) => {
        const legacy = capabilityRequests.flags.set.safeParse(item);
        return legacy.success
          ? legacy.data
          : capabilityRequests.flags.setTarget.parse(item);
      });
      if (
        new Set(operations.map((item) => item.operationId)).size !==
        operations.length
      )
        throw new Error("duplicate operation");
      const inventoryText =
        inventory === undefined
          ? await readFile(join(folder, "inventory.json"), "utf8").catch(
              (error: { code?: string }) => {
                if (error.code === "ENOENT") return undefined;
                throw error;
              },
            )
          : undefined;
      const parsedInventory: unknown =
        inventoryText === undefined ? undefined : JSON.parse(inventoryText);
      if (parsedInventory !== undefined && !Array.isArray(parsedInventory))
        throw new Error("invalid flags inventory");
      const resources =
        inventory ??
        parsedInventory?.map((item: unknown) =>
          capabilityRequests.flags.exists.parse(item),
        );
      const result = serviceRequest(operations, request, now(), resources);
      if (result.changes !== operations) {
        const temporary = join(folder, "service.next");
        await writeFile(
          temporary,
          JSON.stringify({ ...document, operations: result.changes }),
        );
        await rename(temporary, file);
      }
      return result.response;
    } finally {
      await rmdir(lock);
    }
  };
}

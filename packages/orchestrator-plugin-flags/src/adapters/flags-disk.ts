import { mkdir, readFile, rename, rmdir, writeFile } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { capabilityRequests } from "@quatilo/contracts";
import { type State, transition } from "../domain/flags";

export function createDiskFlags(
  folder: string,
  now: () => string,
  inventory?: readonly { flag: string; environment: string }[],
) {
  return async (request: unknown) => {
    if (!isAbsolute(folder))
      throw new Error("flags state folder must be absolute");
    await mkdir(folder, { recursive: true });
    const lock = join(folder, "lock");
    await mkdir(lock);
    try {
      const file = join(folder, "state.json");
      const text = await readFile(file, "utf8").catch(
        (error: { code?: string }) => {
          if (error.code === "ENOENT") return "[]";
          throw error;
        },
      );
      const parsed: unknown = JSON.parse(text);
      if (!Array.isArray(parsed)) throw new Error("invalid flags state");
      const state: State = parsed.map((item) => {
        const legacy = capabilityRequests.flags.set.safeParse(item);
        return legacy.success
          ? legacy.data
          : capabilityRequests.flags.setTarget.parse(item);
      });
      if (new Set(state.map((item) => item.operationId)).size !== state.length)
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
      const result = transition(state, request, now(), resources);
      if (result.state !== state) {
        const temporary = join(folder, "state.next");
        await writeFile(temporary, JSON.stringify(result.state));
        await rename(temporary, file);
      }
      return result.response;
    } finally {
      await rmdir(lock);
    }
  };
}

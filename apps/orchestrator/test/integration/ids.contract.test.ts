import { uuidIds } from "../../src/adapters/uuid-ids.ts";
import { idsContract } from "../../src/testing/ids.contract.ts";

idsContract("random UUIDs", () => uuidIds);

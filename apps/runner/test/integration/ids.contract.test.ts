// Random UUIDs through the same contract suite as the fake ids.
import { uuidIds } from "../../src/adapters/uuid-ids.ts";
import { idsSuite } from "../../src/testing/ids.contract.ts";

idsSuite("uuid", () => uuidIds);

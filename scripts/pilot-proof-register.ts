import { writeFileSync } from "node:fs";
import { join } from "node:path";

const registry = process.env.QUATILO_PILOT_REGISTRY;
if (registry) writeFileSync(join(registry, String(process.pid)), "");

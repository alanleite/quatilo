// Run by the RunFolders integration test in its own process: takes a place
// in the runs folder named by its arguments, prints `held <index>`, and holds
// it until the test kills the process.
import { createDiskRunFolders } from "../../src/adapters/disk-run-folders.ts";
import { systemClock } from "../../src/adapters/system-clock.ts";
import { neverCancelled, testOwner } from "../fixtures/requests.ts";

const [runsFolder = "", runsAtOnce = "1"] = process.argv.slice(2);
const folders = createDiskRunFolders({
  runsFolder,
  runsAtOnce: Number(runsAtOnce),
  clock: systemClock,
  retryMs: 50,
  owner: testOwner(),
});
const place = await folders.takePlace(neverCancelled());
if (place === "cancelled" || place === "failed") process.exit(1);
console.log(`held ${place.index}`);
setInterval(() => {}, 60_000);

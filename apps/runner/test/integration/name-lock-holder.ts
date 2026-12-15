// Run by the NameLocks integration test in its own process: holds the name
// given in the folder given, prints the answer, and stays until it is killed.
import { createFileNameLocks } from "../../src/adapters/file-name-locks.ts";

const [folder = "", ...names] = process.argv.slice(2);
const locks = createFileNameLocks({ folder });
const answers: string[] = [];
for (const name of names) answers.push(await locks.hold(name));
console.log(answers.join(" "));
setInterval(() => {}, 60_000);

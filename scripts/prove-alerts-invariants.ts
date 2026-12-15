import { readFile, writeFile } from "node:fs/promises";

const cases = [
  {
    file: "apps/orchestrator/src/domain/capability-plugins.ts",
    find: 'actual.state === "unknown" ||',
    replace: "false ||",
    failure: "errors and invalid, absent, unknown",
    test: "apps/orchestrator/test/alerts-provider.contract.test.ts",
  },
  {
    file: "apps/orchestrator/src/domain/capability-plugins.ts",
    find: 'actual.state === "pending" ||',
    replace: "false ||",
    failure: "errors and invalid, absent, unknown",
    test: "apps/orchestrator/test/alerts-provider.contract.test.ts",
  },
  {
    file: "apps/orchestrator/src/domain/capability-plugins.ts",
    find: 'actual.state === "failed"',
    replace: "false",
    failure: "errors and invalid, absent, unknown",
    test: "apps/orchestrator/test/alerts-provider.contract.test.ts",
  },
  {
    file: "apps/orchestrator/src/testing/alerts-provider.fake.ts",
    find: "previous.alertId !== data.alertId || previous.message !== data.message",
    replace: "false",
    failure: "sends, observes, replays, and safely handles conflicts",
    test: "apps/orchestrator/test/alerts-provider.contract.test.ts",
  },
  {
    file: "examples/alerts-disk-plugin/index.js",
    find: 'flag: "wx"',
    replace: 'flag: "w"',
    failure: "replaying an identical send does not write the effect again",
    test: "apps/orchestrator/test/integration/alerts-provider.contract.test.ts",
  },
  {
    file: "examples/alerts-mock-plugin/index.js",
    find: "if (!record) await appendFile",
    replace: "if (true) await appendFile",
    failure: "replaying an identical send does not write the effect again",
    test: "apps/orchestrator/test/integration/alerts-provider.contract.test.ts",
  },
];

const baseline = Bun.spawnSync(
  [
    process.execPath,
    "test",
    "apps/orchestrator/test/alerts-provider.contract.test.ts",
  ],
  { stdout: "pipe", stderr: "pipe" },
);
if (baseline.exitCode !== 0)
  throw new Error("unmodified alerts tests do not pass");
const integrationBaseline = Bun.spawnSync(
  [
    process.execPath,
    "test",
    "apps/orchestrator/test/integration/alerts-provider.contract.test.ts",
  ],
  { stdout: "pipe", stderr: "pipe" },
);
if (integrationBaseline.exitCode !== 0)
  throw new Error("unmodified alerts integration tests do not pass");

for (const item of cases) {
  const original = await readFile(item.file, "utf8");
  if (!original.includes(item.find))
    throw new Error(`mutation target missing: ${item.file}`);
  try {
    await writeFile(item.file, original.replace(item.find, item.replace));
    const result = Bun.spawnSync([process.execPath, "test", item.test], {
      stdout: "pipe",
      stderr: "pipe",
    });
    const output = result.stdout.toString() + result.stderr.toString();
    if (
      result.exitCode === 0 ||
      !output
        .split("\n")
        .some((line) => line.includes("(fail)") && line.includes(item.failure))
    )
      throw new Error(`mutation survived: ${item.file}`);
    console.log(`Mutation rejected: ${item.file}`);
  } finally {
    await writeFile(item.file, original);
  }
}

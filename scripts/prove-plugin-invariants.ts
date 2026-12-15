import { readFile, unlink, writeFile } from "node:fs/promises";

const domain = "apps/orchestrator/src/domain/capability-plugins.ts";
const adapter = "apps/orchestrator/src/adapters/capability-plugins.ts";
const domainTest = "apps/orchestrator/test/capability-plugins.test.ts";
const integrationTest =
  "apps/orchestrator/test/integration/capability-plugins.contract.test.ts";
const mutantDomain =
  "apps/orchestrator/src/domain/capability-plugins.mutant.ts";
const mutantAdapter =
  "apps/orchestrator/src/adapters/capability-plugins.mutant.ts";
const mutantDomainTest =
  "apps/orchestrator/test/capability-plugins.mutant.test.ts";
const mutantIntegrationTest =
  "apps/orchestrator/test/integration/capability-plugins.mutant.test.ts";
const created: string[] = [];

async function create(path: string, text: string) {
  await writeFile(path, text, { flag: "wx" });
  created.push(path);
}

async function verify(test: string, mustFail: boolean, expected: string) {
  const child = Bun.spawn([process.execPath, "test", test], {
    env: { ...Bun.env, OTHER: "inherited-for-proof" },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, status] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (
    (status !== 0) !== mustFail ||
    (mustFail && !(out + err).includes(expected))
  )
    throw new Error(`proof failed: ${test}\n${out}${err}`);
}

try {
  const code = await readFile(domain, "utf8");
  const unsafe = code.replace(
    'return pluginFailure("unknown", true);',
    'return { kind: "ok", data: response.data };',
  );
  if (unsafe === code) throw new Error("domain mutation did not apply");
  await create(mutantDomain, unsafe);
  await create(
    mutantDomainTest,
    (await readFile(domainTest, "utf8")).replaceAll(
      "capability-plugins.ts",
      "capability-plugins.mutant.ts",
    ),
  );
  await verify(domainTest, false, "");
  await verify(mutantDomainTest, true, "only a matching, fresh observation");

  const host = await readFile(adapter, "utf8");
  const leaky = host.replace(
    "env: plugin.env,",
    "env: { ...process.env, ...plugin.env },",
  );
  if (leaky === host) throw new Error("environment mutation did not apply");
  await create(mutantAdapter, leaky);
  await create(
    mutantIntegrationTest,
    (await readFile(integrationTest, "utf8")).replaceAll(
      "adapters/capability-plugins.ts",
      "adapters/capability-plugins.mutant.ts",
    ),
  );
  await verify(integrationTest, false, "");
  await verify(
    mutantIntegrationTest,
    true,
    "does not inherit another provider",
  );
  console.log("Both invariant tests rejected their deliberate mutation.");
} finally {
  for (const path of created) await unlink(path);
}

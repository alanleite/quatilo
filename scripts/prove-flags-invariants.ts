import { readFile, unlink, writeFile } from "node:fs/promises";

const root = "packages/orchestrator-plugin-flags";
const created: string[] = [];
async function create(path: string, contents: string) {
  await writeFile(path, contents, { flag: "wx" });
  created.push(path);
}
async function run(args: string[], shouldFail: boolean, expected = "") {
  const child = Bun.spawn([process.execPath, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (
    (code !== 0) !== shouldFail ||
    (shouldFail && !(out + err).includes(expected))
  )
    throw new Error(`Invariant proof failed:\n${out}${err}`);
}

try {
  await run(["scripts/prove-plugin-invariants.ts"], false);
  const domain = `${root}/src/domain/flags.ts`;
  const mutantDomain = `${root}/src/domain/flags.mutant.ts`;
  const fake = `${root}/src/testing/index.ts`;
  const mutantFake = `${root}/src/testing/index.mutant.ts`;
  const test = `${root}/test/flags.contract.test.ts`;
  const mutantTest = `${root}/test/flags.mutant.test.ts`;
  const original = await readFile(domain, "utf8");
  const mutation = original.replace(
    '!prior && envelope.operation === "set"',
    'envelope.operation === "set"',
  );
  if (mutation === original) throw new Error("mutation did not apply");
  await create(mutantDomain, mutation);
  await create(
    mutantFake,
    (await readFile(fake, "utf8")).replace(
      "../domain/flags",
      "../domain/flags.mutant",
    ),
  );
  await create(
    mutantTest,
    (await readFile(test, "utf8"))
      .replace("../src/testing", "../src/testing/index.mutant")
      .replace("../src/domain/flags", "../src/domain/flags.mutant"),
  );
  await run(["test", test], false);
  await run(
    ["test", mutantTest],
    true,
    "replaying an operation never performs its effect twice",
  );
  const mock = "packages/orchestrator-plugin-flags-mock";
  const mockDomain = `${mock}/src/domain/service.ts`;
  const mutantMockDomain = `${mock}/src/domain/service.mutant.ts`;
  const mockTest = `${mock}/test/flags.contract.test.ts`;
  const mutantMockTest = `${mock}/test/flags.mutant.test.ts`;
  const mockOriginal = await readFile(mockDomain, "utf8");
  const mockMutation = mockOriginal.replace(
    '!original && request.operation === "set"',
    'request.operation === "set"',
  );
  if (mockMutation === mockOriginal)
    throw new Error("mock mutation did not apply");
  await create(mutantMockDomain, mockMutation);
  await create(
    mutantMockTest,
    (await readFile(mockTest, "utf8")).replace(
      "../src/domain/service",
      "../src/domain/service.mutant",
    ),
  );
  await run(["test", mockTest], false);
  await run(
    ["test", mutantMockTest],
    true,
    "replaying an operation never performs its effect twice",
  );
  console.log("Flag invariant mutations were rejected.");
} finally {
  for (const path of created) await unlink(path);
}

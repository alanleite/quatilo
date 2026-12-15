import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createCandidateValidator } from "../../src/adapters/candidate-validation";

async function fixture(mutating: "none" | "changed" | "restored" = "none") {
  const root = await mkdtemp(join(tmpdir(), "quatilo-validation-"));
  const candidate = join(root, "candidate");
  const workspace = join(root, "workspace");
  const config = join(root, "runner.json");
  await mkdir(candidate);
  await mkdir(workspace);
  await writeFile(join(workspace, "catalog.yaml"), "before");
  await writeFile(config, "{}");
  for (const program of ["studio", "orchestrator", "runner", "studio-web"]) {
    const path = join(candidate, program);
    const target = join(workspace, "catalog.yaml");
    const change =
      mutating !== "none" && program === "runner"
        ? `printf after > '${target}'${mutating === "restored" ? `\nprintf before > '${target}'` : ""}`
        : ":";
    await writeFile(
      path,
      `#!/bin/sh\n[ -z "$DATABASE_URL" ] && [ -z "$GH_TOKEN" ] || exit 9\n${change}\n`,
    );
    await chmod(path, 0o700);
  }
  return {
    root,
    candidate,
    workspace,
    config,
    validate: createCandidateValidator({
      workspace,
      services: ["studio", "orchestrator", "runner", "studio-web"],
      runnerConfig: config,
      studioUrl: "http://127.0.0.1:1",
    }),
  };
}

test("candidate validation runs each local validator without inherited database or tokens", async () => {
  const h = await fixture();
  const database = process.env.DATABASE_URL;
  const token = process.env.GH_TOKEN;
  try {
    process.env.DATABASE_URL = "synthetic-database-secret";
    process.env.GH_TOKEN = "synthetic-token";
    expect(await h.validate(h.candidate)).toEqual([]);
  } finally {
    if (database === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = database;
    if (token === undefined) delete process.env.GH_TOKEN;
    else process.env.GH_TOKEN = token;
    await rm(h.root, { recursive: true, force: true });
  }
});

test("a standalone Runner validates only its local service", async () => {
  const h = await fixture();
  try {
    for (const name of ["studio", "orchestrator", "studio-web"])
      await rm(join(h.candidate, name));
    const validate = createCandidateValidator({
      workspace: h.workspace,
      services: ["runner"],
      runnerConfig: h.config,
    });
    expect(await validate(h.candidate)).toEqual([]);
  } finally {
    await rm(h.root, { recursive: true, force: true });
  }
});

test("candidate validation refuses workspace changes while validators run", async () => {
  const h = await fixture("changed");
  try {
    expect(await h.validate(h.candidate)).toEqual([
      "workspace or configuration changed during validation",
    ]);
  } finally {
    await rm(h.root, { recursive: true, force: true });
  }
});

test("changes restored to their original bytes are still detected", async () => {
  const h = await fixture("restored");
  try {
    expect(await h.validate(h.candidate)).toEqual([
      "workspace or configuration changed during validation",
    ]);
  } finally {
    await rm(h.root, { recursive: true, force: true });
  }
});

test("candidate validation reports the offending file and property", async () => {
  const h = await fixture();
  try {
    const script = join(h.candidate, "studio");
    await writeFile(
      script,
      "#!/bin/sh\necho 'catalog.yaml: category is invalid' >&2\nexit 2\n",
    );
    await chmod(script, 0o700);
    expect(await h.validate(h.candidate)).toEqual([
      "catalog.yaml: category is invalid",
    ]);
  } finally {
    await rm(h.root, { recursive: true, force: true });
  }
});

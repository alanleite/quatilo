import { expect, test } from "bun:test";
import { runtimeSourcesAsset, runtimeSourcesTag } from "./release-notices";
import { type GitHub, publishRuntimeSources } from "./runtime-sources";

const endpoint = "repos/example/quatilo/releases";
const digest = `sha256:${"c".repeat(64)}`;

function fakeGitHub(
  initial?: Readonly<{ draft: boolean; assets: { state: string }[] }>,
) {
  const commands: string[] = [];
  let release = initial && {
    id: 7,
    tag_name: runtimeSourcesTag,
    draft: initial.draft,
    assets: initial.assets.map((asset) => ({
      name: runtimeSourcesAsset,
      digest,
      ...asset,
    })),
  };
  const gh: GitHub = async (args) => {
    const reply = (value: unknown) => ({
      code: 0,
      output: JSON.stringify(value),
    });
    if (args.includes(`${endpoint}?per_page=100`)) {
      commands.push("list");
      return reply([
        [{ tag_name: "release-x", draft: false, assets: [] }],
        release ? [release] : [],
      ]);
    }
    if (args.includes("POST") && args.includes(endpoint)) {
      commands.push("draft");
      release = { id: 7, tag_name: runtimeSourcesTag, draft: true, assets: [] };
      return reply(release);
    }
    if (
      args.some((arg) =>
        arg.startsWith(
          `https://uploads.github.com/${endpoint}/7/assets?name=${runtimeSourcesAsset}`,
        ),
      )
    ) {
      commands.push(`upload ${args[args.indexOf("--input") + 1]}`);
      release?.assets.push({
        name: runtimeSourcesAsset,
        state: "uploaded",
        digest,
      });
      return reply({});
    }
    if (args.includes("PATCH") && args.includes(`${endpoint}/7`)) {
      commands.push("publish");
      if (release) release.draft = false;
      return reply(release);
    }
    throw new Error(`unexpected command: ${args.join(" ")}`);
  };
  return { gh, commands };
}

test("builds and publishes the runtime sources once per Bun revision", async () => {
  const github = fakeGitHub();
  let builds = 0;
  const archive = async () => {
    builds++;
    return "/tmp/runtime-sources.tar.gz";
  };
  expect(
    await publishRuntimeSources(
      github.gh,
      "example/quatilo",
      "a".repeat(40),
      archive,
    ),
  ).toBe("published");
  expect(github.commands).toEqual([
    "list",
    "draft",
    "upload /tmp/runtime-sources.tar.gz",
    "publish",
    "list",
  ]);
  expect(
    await publishRuntimeSources(
      github.gh,
      "example/quatilo",
      "b".repeat(40),
      archive,
    ),
  ).toBe("already-published");
  expect(builds).toBe(1);
});

test("a rerun resumes an uploaded draft without building again", async () => {
  const github = fakeGitHub({ draft: true, assets: [{ state: "uploaded" }] });
  expect(
    await publishRuntimeSources(
      github.gh,
      "example/quatilo",
      "a".repeat(40),
      async () => {
        throw new Error("must not build");
      },
    ),
  ).toBe("published");
  expect(github.commands).toEqual(["list", "publish", "list"]);
});

test("an incomplete upload or a published release without its archive is never changed", async () => {
  for (const initial of [
    { draft: true, assets: [{ state: "starter" }] },
    { draft: false, assets: [] },
  ]) {
    const github = fakeGitHub(initial);
    await expect(
      publishRuntimeSources(
        github.gh,
        "example/quatilo",
        "a".repeat(40),
        async () => "x",
      ),
    ).rejects.toThrow();
    expect(github.commands).toEqual(["list"]);
  }
});

test("a failing GitHub command stops publication", async () => {
  await expect(
    publishRuntimeSources(
      async () => ({ code: 1, output: "" }),
      "example/quatilo",
      "a".repeat(40),
      async () => "x",
    ),
  ).rejects.toThrow("cannot list releases");
});

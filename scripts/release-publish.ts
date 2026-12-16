import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  attestationRef,
  createArchiveReader,
  readRelease,
  releaseTag,
} from "@quatilo/release-schema";
import { releaseIndex } from "./release-index";
import {
  releaseNoticesProblems,
  runtimeSourcesAsset,
  runtimeSourcesTag,
} from "./release-notices";

/** The GitHub release an index names: its tag, commit and whether it is a test build. */
export type Target = Readonly<{
  tag: string;
  commit: string;
  prerelease: boolean;
}>;

export type Publisher = Readonly<{
  inspect: (target: Target) => Promise<
    | Readonly<{ kind: "missing" }>
    | Readonly<{
        kind: "draft" | "published";
        commit: string;
        assets: Readonly<Record<string, string>>;
      }>
  >;
  /** Creates the draft with `notes` as its description. */
  createDraft: (target: Target, notes: string) => Promise<boolean>;
  upload: (tag: string, name: string, bytes: Uint8Array) => Promise<boolean>;
  publish: (target: Target) => Promise<boolean>;
  /** Whether the release `tag` is published with an uploaded `asset`. */
  hasPublishedAsset: (tag: string, asset: string) => Promise<boolean>;
}>;

export async function publishRelease(
  publisher: Publisher,
  verify:
    | undefined
    | ((
        input: Readonly<{
          repository: string;
          commit: string;
          index: Uint8Array;
          evidence: Uint8Array;
        }>,
      ) => Promise<boolean>),
  input: Readonly<{
    repository: string;
    index: Uint8Array;
    evidence: Uint8Array;
    mac: Uint8Array;
    linux: Uint8Array;
    arm: Uint8Array;
    /** The release description; a default names the version and commit. */
    notes?: string;
  }>,
): Promise<
  | Readonly<{ kind: "published" | "already-published" }>
  | Readonly<{ kind: "refused" | "failed"; reason?: string }>
> {
  try {
    if (
      !/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(input.repository) ||
      input.repository
        .split("/")
        .some((part) => part === "." || part === "..") ||
      input.index.length > 1024 * 1024 ||
      (Boolean(verify) && !input.evidence.length) ||
      input.evidence.length > 8 * 1024 * 1024 ||
      input.mac.length > 1024 * 1024 * 1024 + 16 * 1024 * 1024 ||
      input.linux.length > 1024 * 1024 * 1024 + 16 * 1024 * 1024 ||
      input.arm.length > 1024 * 1024 * 1024 + 16 * 1024 * 1024
    )
      return { kind: "refused" };
    const index = new Uint8Array(input.index);
    const evidence = new Uint8Array(input.evidence);
    const { mac, linux, arm } = input;
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(index));
    } catch {
      return { kind: "refused" };
    }
    const parsed = readRelease(raw);
    if (parsed.kind !== "release") return { kind: "refused" };
    const armBundle = parsed.value.bundles["linux-arm64"];
    if (!armBundle) return { kind: "refused" };
    if (
      verify &&
      !(await verify({
        repository: input.repository,
        commit: parsed.value.commit,
        index: new Uint8Array(index),
        evidence: new Uint8Array(evidence),
      }))
    )
      return { kind: "refused" };
    const checked = await releaseIndex(
      { manifest: parsed.value.bundles["darwin-arm64"].manifest, archive: mac },
      { manifest: parsed.value.bundles["linux-x64"].manifest, archive: linux },
      { manifest: armBundle.manifest, archive: arm },
    ).catch(() => null);
    if (!Bun.deepEquals(checked, parsed.value)) return { kind: "refused" };
    for (const [platform, archive] of [
      ["darwin-arm64", mac],
      ["linux-x64", linux],
      ["linux-arm64", arm],
    ] as const) {
      const bundle = parsed.value.bundles[platform];
      if (!bundle) return { kind: "refused" };
      const read = await createArchiveReader().read(
        archive,
        bundle.manifest,
        bundle.digest,
      );
      const files = read.kind === "files" ? read.files : undefined;
      const notices = files?.get("THIRD_PARTY_NOTICES");
      const license = files?.get("LICENSE");
      const problems =
        notices && license?.length
          ? releaseNoticesProblems(new TextDecoder().decode(notices), platform)
          : ["LICENSE or THIRD_PARTY_NOTICES is missing"];
      if (problems.length)
        return {
          kind: "refused",
          reason: `${platform} notices are incomplete: ${problems.join("; ")}`,
        };
    }
    if (
      !(await publisher.hasPublishedAsset(
        runtimeSourcesTag,
        runtimeSourcesAsset,
      ))
    )
      return {
        kind: "refused",
        reason: `corresponding source ${runtimeSourcesTag} is not published`,
      };
    const tag = releaseTag(parsed.value);
    const target: Target = {
      tag,
      commit: parsed.value.commit,
      prerelease: parsed.value.version === undefined,
    };
    const files = new Map([
      ["release.json", index],
      ...(evidence.length ? [["release.evidence", evidence] as const] : []),
      [parsed.value.bundles["darwin-arm64"].archive, mac],
      [parsed.value.bundles["linux-x64"].archive, linux],
      [armBundle.archive, arm],
    ]);
    if (files.size !== (evidence.length ? 5 : 4)) return { kind: "refused" };
    const expected = Object.fromEntries(
      [...files].map(([name, bytes]) => [
        name,
        `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`,
      ]),
    );
    const matches = (assets: Readonly<Record<string, string>>) =>
      Object.entries(assets).every(
        ([name, digest]) =>
          Object.hasOwn(expected, name) && expected[name] === digest,
      );
    const complete = (assets: Readonly<Record<string, string>>) =>
      matches(assets) && Object.keys(assets).length === files.size;
    const initial = await publisher.inspect(target);
    if (initial.kind === "published")
      return initial.commit === parsed.value.commit &&
        Object.keys(initial.assets).length === files.size &&
        [...files.keys()].every((name) =>
          /^sha256:[0-9a-f]{64}$/.test(initial.assets[name]),
        )
        ? { kind: "already-published" }
        : { kind: "refused" };
    let remote = initial;
    if (remote.kind === "missing") {
      const notes =
        input.notes?.trim() ||
        `Quatilo ${target.prerelease ? "test build" : tag} from ${target.commit}.`;
      if (!(await publisher.createDraft(target, notes)))
        return { kind: "failed", reason: "could not create draft" };
      remote = await publisher.inspect(target);
    }
    if (
      remote.kind !== "draft" ||
      remote.commit !== parsed.value.commit ||
      !matches(remote.assets)
    )
      return { kind: "refused", reason: "draft identity or assets conflict" };
    for (const [name, bytes] of files)
      if (
        !Object.hasOwn(remote.assets, name) &&
        !(await publisher.upload(tag, name, bytes))
      )
        return { kind: "failed", reason: `could not upload ${name}` };
    remote = await publisher.inspect(target);
    if (
      remote.kind !== "draft" ||
      remote.commit !== parsed.value.commit ||
      !complete(remote.assets)
    )
      return { kind: "failed", reason: "draft assets did not verify" };
    if (!(await publisher.publish(target)))
      return { kind: "failed", reason: "could not publish draft" };
    remote = await publisher.inspect(target);
    return remote.kind === "published" &&
      remote.commit === parsed.value.commit &&
      complete(remote.assets)
      ? { kind: "published" }
      : { kind: "failed", reason: "published release did not verify" };
  } catch (error) {
    return {
      kind: "failed",
      reason: Error.isError(error) ? error.message : String(error),
    };
  }
}

async function githubCommand(args: string[]) {
  const child = Bun.spawn(["gh", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const [code, output] = await Promise.all([
    child.exited,
    new Response(child.stdout).text(),
  ]);
  return { code, output };
}

export function githubPublisher(
  repository: string,
  temporary: string,
  gh = githubCommand,
): Publisher {
  const endpoint = `repos/${repository}/releases`;
  const ids = new Map<string, number>();
  const created = new Map<string, unknown>();
  const get = (path: string) =>
    gh(["api", path, "--header", "Cache-Control: no-cache"]);
  return {
    async inspect({ tag, commit, prerelease }) {
      const id = ids.get(tag);
      let release: {
        id: number;
        tag_name: string;
        draft: boolean;
        prerelease: boolean;
        target_commitish: string;
        assets: {
          id: number;
          name: string;
          state: string;
          digest: string;
          size: number;
        }[];
      };
      if (created.has(tag)) {
        release = created.get(tag) as typeof release;
        created.delete(tag);
      } else if (id !== undefined) {
        const result = await get(`${endpoint}/${id}`);
        if (result.code !== 0) throw new Error("cannot read release by ID");
        release = JSON.parse(result.output);
      } else {
        const result = await gh([
          "api",
          "--paginate",
          "--slurp",
          `${endpoint}?per_page=100`,
          "--header",
          "Cache-Control: no-cache",
        ]);
        if (result.code !== 0) throw new Error("cannot list releases");
        const matches = JSON.parse(result.output)
          .flat()
          .filter((entry: { tag_name: string }) => entry.tag_name === tag);
        if (matches.length === 0) return { kind: "missing" };
        if (matches.length !== 1) throw new Error("ambiguous release tag");
        release = matches[0];
      }
      if (
        !Number.isSafeInteger(release?.id) ||
        release.id < 1 ||
        (id !== undefined && release.id !== id) ||
        release.tag_name !== tag ||
        typeof release.draft !== "boolean"
      )
        throw new Error("invalid release identity");
      if (release.prerelease !== prerelease || !Array.isArray(release.assets))
        throw new Error("invalid release metadata");
      const ref = await get(
        `repos/${repository}/git/matching-refs/tags/${tag}`,
      );
      if (ref.code !== 0) throw new Error("cannot read release tag");
      const refs = JSON.parse(ref.output).filter(
        (entry: { ref: string }) => entry.ref === `refs/tags/${tag}`,
      );
      let object = refs.length === 1 ? refs[0].object : null;
      if (object?.type === "tag") {
        if (!/^[0-9a-f]{40}$/.test(object.sha))
          throw new Error("release tag points to an unexpected commit");
        const annotated = await get(
          `repos/${repository}/git/tags/${object.sha}`,
        );
        if (annotated.code !== 0) throw new Error("cannot read release tag");
        object = JSON.parse(annotated.output).object;
      }
      if (
        refs.length > 1 ||
        (refs.length === 0 &&
          (!release.draft || release.target_commitish !== commit)) ||
        (refs.length === 1 &&
          (object?.type !== "commit" || object.sha !== commit))
      )
        throw new Error("release tag points to an unexpected commit");
      const assets: Record<string, string> = Object.create(null);
      for (const asset of release.assets) {
        if (
          asset.state !== "uploaded" ||
          !/^sha256:[0-9a-f]{64}$/.test(asset.digest) ||
          Object.hasOwn(assets, asset.name)
        )
          throw new Error("invalid release asset metadata");
        assets[asset.name] = asset.digest;
      }
      if (!release.draft) {
        const index = release.assets.find(
          (asset: { name: string }) => asset.name === "release.json",
        );
        if (
          !index ||
          !Number.isSafeInteger(index.id) ||
          index.id < 1 ||
          !Number.isSafeInteger(index.size) ||
          index.size < 1 ||
          index.size > 1024 * 1024
        )
          throw new Error("published release index is unavailable");
        const response = await gh([
          "api",
          `repos/${repository}/releases/assets/${index.id}`,
          "--header",
          "Accept: application/octet-stream",
        ]);
        const digest = new Bun.CryptoHasher("sha256")
          .update(response.output)
          .digest("hex");
        if (response.code !== 0 || `sha256:${digest}` !== index.digest)
          throw new Error(
            "published release index differs from GitHub's digest",
          );
        const parsed = readRelease(JSON.parse(response.output));
        if (
          parsed.kind !== "release" ||
          parsed.value.commit !== commit ||
          releaseTag(parsed.value) !== tag ||
          Object.values(parsed.value.bundles).some(
            (bundle) => assets[bundle.archive] !== bundle.digest,
          )
        )
          throw new Error("published release assets differ from the index");
      }
      ids.set(tag, release.id);
      return {
        kind: release.draft ? "draft" : "published",
        commit,
        assets,
      };
    },
    async createDraft({ tag, commit, prerelease }, notes) {
      const result = await gh([
        "api",
        "--method",
        "POST",
        endpoint,
        "-f",
        `tag_name=${tag}`,
        "-f",
        `target_commitish=${commit}`,
        "-f",
        `name=${tag}`,
        "-f",
        `body=${notes}`,
        "-F",
        "draft=true",
        "-F",
        `prerelease=${prerelease}`,
      ]);
      if (result.code !== 0) return false;
      created.set(tag, JSON.parse(result.output));
      return true;
    },
    async upload(tag, name, bytes) {
      const id = ids.get(tag);
      if (id === undefined) return false;
      const path = join(temporary, name);
      await Bun.write(path, bytes);
      try {
        return (
          (
            await gh([
              "api",
              "--method",
              "POST",
              `https://uploads.github.com/${endpoint}/${id}/assets?name=${encodeURIComponent(name)}`,
              "--header",
              "Content-Type: application/octet-stream",
              "--input",
              path,
            ])
          ).code === 0
        );
      } finally {
        await rm(path);
      }
    },
    async hasPublishedAsset(tag, asset) {
      const result = await get(`${endpoint}/tags/${encodeURIComponent(tag)}`);
      if (result.code !== 0) return false;
      const release = JSON.parse(result.output);
      return (
        release.tag_name === tag &&
        release.draft === false &&
        Array.isArray(release.assets) &&
        release.assets.some(
          (entry: { name: string; state: string; digest: string }) =>
            entry.name === asset &&
            entry.state === "uploaded" &&
            /^sha256:[0-9a-f]{64}$/.test(entry.digest),
        )
      );
    },
    async publish({ tag, prerelease }) {
      const id = ids.get(tag);
      if (id === undefined) return false;
      return (
        (
          await gh([
            "api",
            "--method",
            "PATCH",
            `${endpoint}/${id}`,
            "-F",
            "draft=false",
            "-f",
            `make_latest=${prerelease ? "false" : "true"}`,
          ])
        ).code === 0
      );
    },
  };
}

/**
 * A publisher for a rehearsal: it reads GitHub as the real one does and logs
 * each write instead of making it, keeping the state the writes would leave.
 */
export function rehearsalPublisher(
  real: Publisher,
  log: (line: string) => void,
): Publisher {
  let draft: { commit: string; assets: Record<string, string> } | null = null;
  let published = false;
  return {
    async inspect(target) {
      if (!draft) return real.inspect(target);
      return {
        kind: published ? "published" : "draft",
        commit: draft.commit,
        assets: { ...draft.assets },
      };
    },
    async createDraft(target, notes) {
      draft = { commit: target.commit, assets: Object.create(null) };
      log(
        `would create the draft ${target.tag} at ${target.commit}${target.prerelease ? " as a pre-release" : ""}, with these notes:\n${notes}`,
      );
      return true;
    },
    async upload(tag, name, bytes) {
      if (!draft) return false;
      draft.assets[name] =
        `sha256:${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}`;
      log(`would upload ${name} (${bytes.length} bytes) to ${tag}`);
      return true;
    },
    async publish(target) {
      if (!draft) return false;
      published = true;
      log(
        `would publish ${target.tag}${target.prerelease ? "" : " and mark it Latest"}`,
      );
      return true;
    },
    async hasPublishedAsset(tag, asset) {
      if (await real.hasPublishedAsset(tag, asset)) return true;
      log(`would publish ${asset} in ${tag} first`);
      return true;
    },
  };
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  const rehearsal = args[0] === "--rehearsal";
  const [indexPath, macPath, linuxPath, armPath, evidencePath, ...extra] =
    rehearsal ? args.slice(1) : args;
  const notesPath = process.env.RELEASE_NOTES;
  const repository = process.env.GITHUB_REPOSITORY;
  const commit = process.env.GITHUB_SHA;
  const ref = process.env.GITHUB_REF;
  try {
    if (
      !indexPath ||
      !macPath ||
      !linuxPath ||
      !armPath ||
      extra.length ||
      !ref ||
      !repository ||
      (repository !== "alanleite/quatilo" &&
        process.env.PUBLIC_RELEASES_ENABLED !== "true") ||
      (!rehearsal && process.env.PRIVATE_RELEASE !== "true" && !evidencePath) ||
      !commit ||
      !notesPath ||
      !process.env.GH_TOKEN
    )
      throw new Error("publication requires the release workflow");
    const indexFile = Bun.file(indexPath);
    if (indexFile.size > 1024 * 1024)
      throw new Error("release index exceeds the limit");
    const index = await indexFile.bytes();
    const parsed = readRelease(JSON.parse(new TextDecoder().decode(index)));
    if (parsed.kind !== "release" || parsed.value.commit !== commit)
      throw new Error("release source does not match the workflow commit");
    if (parsed.value.version === undefined)
      throw new Error("only a version is published; a build of main is not");
    if (!rehearsal && ref !== attestationRef(parsed.value.version))
      throw new Error("a version publishes only from its tag");
    const notesFile = Bun.file(notesPath);
    if (notesFile.size > 100_000)
      throw new Error("release notes exceed the limit");
    const notes = (await notesFile.text()).trim();
    if (!notes) throw new Error("release notes are empty");
    const archives = [
      Bun.file(macPath),
      Bun.file(linuxPath),
      Bun.file(armPath),
    ];
    if (archives.some((file) => file.size > 1040 * 1024 * 1024))
      throw new Error("release archive exceeds the limit");
    const evidenceFile = evidencePath ? Bun.file(evidencePath) : null;
    if (
      evidenceFile &&
      (!evidenceFile.size || evidenceFile.size > 8 * 1024 * 1024)
    )
      throw new Error("release provenance evidence is missing or too large");
    const temporary = await mkdtemp(join(tmpdir(), "quatilo-publish-"));
    try {
      const github = githubPublisher(repository, temporary);
      const result = await publishRelease(
        rehearsal
          ? rehearsalPublisher(github, (line) => console.log(line))
          : github,
        undefined,
        {
          repository,
          index,
          evidence: evidenceFile
            ? await evidenceFile.bytes()
            : new Uint8Array(),
          mac: await archives[0].bytes(),
          linux: await archives[1].bytes(),
          arm: await archives[2].bytes(),
          notes,
        },
      );
      console.log(
        `Release ${releaseTag(parsed.value)}: ${result.kind}${"reason" in result && result.reason ? ` (${result.reason})` : ""}${rehearsal ? " in a rehearsal; nothing was written" : ""}`,
      );
      if (!["published", "already-published"].includes(result.kind))
        process.exitCode = 1;
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  } catch (error) {
    console.error(
      `Release publication failed: ${Error.isError(error) ? error.message : String(error)}`,
    );
    process.exitCode = 1;
  }
}

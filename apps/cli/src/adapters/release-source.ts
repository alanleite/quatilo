import { realpath } from "node:fs/promises";
import {
  isReleasePlatform,
  readRelease,
  releaseTag,
} from "@quatilo/release-schema";
import { releaseRepositoryName } from "../domain/installation-settings";
import type { ReleaseRequest } from "../domain/stage";
import {
  channels,
  inSelection,
  isReleaseTag,
  newestFirst,
} from "../domain/version";
import type { ReleaseSource } from "../ports";
import { readReleaseFile } from "./version-identity";

const indexLimit = 1024 * 1024;
const evidenceLimit = 8 * 1024 * 1024;
const archiveLimit = 1040 * 1024 * 1024;
const refused = (reason: string) => ({ kind: "refused", reason }) as const;

type Asset = Readonly<{
  id: number;
  name: string;
  size: number;
  state: string;
  digest: string | null;
}>;
type Listing = Readonly<{
  id: number;
  tag: string;
  created: string;
  assets: readonly Asset[];
}>;

const validRequest = (options: ReleaseRequest) =>
  typeof options === "object" &&
  options !== null &&
  releaseRepositoryName.safeParse(options.repository).success &&
  isReleasePlatform(options.platform) &&
  typeof options.root === "string" &&
  options.root.startsWith("/") &&
  !options.root.includes("\0") &&
  typeof options.selection === "object" &&
  options.selection !== null &&
  (options.selection.kind === "channel"
    ? channels.includes(options.selection.channel)
    : options.selection.kind === "tag" &&
      typeof options.selection.tag === "string" &&
      isReleaseTag(options.selection.tag));

const identityOf = (
  release: Readonly<{ version?: string; commit: string; timestamp: string }>,
) => ({
  version: release.version ?? null,
  commit: release.commit,
  timestamp: release.timestamp,
});

export function createLocalReleaseSource(
  folder: string,
  signed = false,
): ReleaseSource {
  return {
    async latest(options) {
      if (!validRequest(options)) return refused("invalid release request");
      const root = await realpath(folder).catch(() => null);
      if (!root) return refused("local release folder is unavailable");
      const index = await readReleaseFile(root, "release.json", indexLimit);
      if (!index) return refused("release.json is missing or unreadable");
      let raw: unknown;
      try {
        raw = JSON.parse(
          new TextDecoder("utf-8", { fatal: true }).decode(index),
        );
      } catch {
        return refused("release.json is invalid");
      }
      const parsed = readRelease(raw);
      if (parsed.kind !== "release") return refused("release.json is invalid");
      if (
        options.selection.kind === "tag" &&
        options.selection.tag !== releaseTag(parsed.value)
      )
        return refused(`release ${options.selection.tag} is unavailable`);
      const archiveName = parsed.value.bundles[options.platform]?.archive;
      if (!archiveName)
        return refused(`release has no ${options.platform} bundle`);
      const evidence =
        (await readReleaseFile(root, "release.evidence", evidenceLimit)) ??
        new Uint8Array();
      if (signed && !evidence.length)
        return refused("release.evidence is required for GitHub provenance");
      const archive = await readReleaseFile(root, archiveName, archiveLimit);
      if (!archive?.length)
        return refused(`platform archive is unavailable: ${archiveName}`);
      return {
        kind: "release",
        input: {
          ...options,
          commit: parsed.value.commit,
          index,
          evidence,
          requireAttestation: signed,
          archive,
        },
        identity: identityOf(parsed.value),
      };
    },
  };
}

export function createReleaseSource(
  input: Readonly<{
    token?: () => Promise<string | null>;
    signed?: boolean;
    fetcher?: (url: URL, options: RequestInit) => Promise<Response>;
  }>,
): ReleaseSource {
  const request = input.fetcher ?? fetch;
  async function bytes(
    path: string,
    limit: number,
    binary: boolean,
    token: string | null,
  ): Promise<Uint8Array | null> {
    let url = new URL(path, "https://api.github.com");
    for (let redirects = 0; redirects < 4; redirects++) {
      if (
        url.protocol !== "https:" ||
        url.port !== "" ||
        url.username !== "" ||
        url.password !== "" ||
        ![
          "api.github.com",
          "github.com",
          "objects.githubusercontent.com",
          "release-assets.githubusercontent.com",
        ].includes(url.hostname)
      )
        return null;
      const headers: Record<string, string> = {
        Accept: binary
          ? "application/octet-stream"
          : "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      };
      if (url.origin === "https://api.github.com" && token)
        headers.Authorization = `Bearer ${token}`;
      const response = await request(url, {
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(120_000),
      });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        await response.body?.cancel();
        if (!binary || !location) return null;
        url = new URL(location, url);
        continue;
      }
      if (!response.ok || !response.body) return null;
      const announced = response.headers.get("content-length");
      if (
        announced !== null &&
        (!/^\d+$/.test(announced) || Number(announced) > limit)
      ) {
        await response.body.cancel();
        return null;
      }
      const reader = response.body.getReader();
      const chunks: Uint8Array[] = [];
      let length = 0;
      for (;;) {
        const part = await reader.read();
        if (part.done) break;
        length += part.value.byteLength;
        if (length > limit) {
          await reader.cancel();
          return null;
        }
        chunks.push(part.value);
      }
      const result = new Uint8Array(length);
      let offset = 0;
      for (const chunk of chunks) {
        result.set(chunk, offset);
        offset += chunk.length;
      }
      return result;
    }
    return null;
  }
  return {
    async latest(options) {
      if (!validRequest(options)) return refused("invalid release request");
      try {
        let authentication: Promise<string | null> | undefined;
        const read = async (path: string, limit: number, binary: boolean) => {
          const token = (await authentication) ?? null;
          const data = await bytes(path, limit, binary, token);
          if (data || token || !input.token) return data;
          authentication ??= input
            .token()
            .then((value) =>
              value && /^[^\s]{1,4096}$/.test(value) ? value : null,
            );
          const retry = await authentication;
          return retry ? bytes(path, limit, binary, retry) : null;
        };
        const repositoryData = await read(
          `/repos/${options.repository}`,
          indexLimit,
          false,
        );
        const repository = repositoryData
          ? JSON.parse(new TextDecoder().decode(repositoryData))
          : null;
        if (
          typeof repository?.private !== "boolean" ||
          (repository.private && !(await authentication)) ||
          typeof repository.full_name !== "string" ||
          repository.full_name.toLowerCase() !==
            options.repository.toLowerCase()
        )
          return refused(
            "GitHub release repository is unavailable; private repositories require a read token",
          );
        const releases: Listing[] = [];
        const signed = input.signed || !repository.private;
        // shortcut: scan at most 1,000 releases; add incremental paging when needed.
        for (let page = 1; page <= 10; page++) {
          const data = await read(
            `/repos/${options.repository}/releases?per_page=100&page=${page}`,
            4 * 1024 * 1024,
            false,
          );
          if (!data) return refused("release listing is unavailable");
          const raw: unknown = JSON.parse(
            new TextDecoder("utf-8", { fatal: true }).decode(data),
          );
          if (!Array.isArray(raw)) return refused("release listing is invalid");
          if (raw.length > 100) return refused("release listing is invalid");
          for (const item of raw) {
            if (
              typeof item !== "object" ||
              item === null ||
              typeof item.draft !== "boolean" ||
              typeof item.prerelease !== "boolean" ||
              (item.published_at !== null &&
                typeof item.published_at !== "string") ||
              !Array.isArray(item.assets)
            )
              return refused("release listing is invalid");
            if (item.draft || item.published_at === null) continue;
            if (
              typeof item.tag_name !== "string" ||
              !inSelection(options.selection, item.tag_name, item.prerelease)
            )
              continue;
            if (
              typeof item.created_at !== "string" ||
              !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(item.created_at) ||
              Number.isNaN(Date.parse(item.created_at)) ||
              new Date(item.created_at).toISOString() !==
                item.created_at.replace("Z", ".000Z")
            )
              return refused("release listing is invalid");
            const assets: Asset[] = [];
            for (const asset of item.assets) {
              if (
                typeof asset !== "object" ||
                asset === null ||
                !Number.isSafeInteger(asset.id) ||
                asset.id <= 0 ||
                typeof asset.name !== "string" ||
                typeof asset.state !== "string" ||
                !Number.isSafeInteger(asset.size) ||
                asset.size < 0
              )
                return refused("release listing is invalid");
              assets.push({
                id: asset.id,
                name: asset.name,
                state: asset.state,
                size: asset.size,
                digest:
                  typeof asset.digest === "string" &&
                  /^sha256:[0-9a-f]{64}$/.test(asset.digest)
                    ? asset.digest
                    : null,
              });
            }
            if (
              new Set(assets.map((asset) => asset.name)).size !==
                assets.length ||
              new Set(assets.map((asset) => asset.id)).size !== assets.length
            )
              return refused("release assets are ambiguous");
            releases.push({
              id: Number.isSafeInteger(item.id) ? item.id : 0,
              tag: item.tag_name,
              created: item.created_at,
              assets,
            });
          }
          if (raw.length < 100) break;
          if (page === 10) return refused("release listing exceeds the limit");
        }
        for (const release of newestFirst(options.selection, releases)) {
          const asset = (name: string) =>
            release.assets.find(
              (entry) => entry.name === name && entry.state === "uploaded",
            );
          const indexAsset = asset("release.json");
          const evidenceAsset = asset("release.evidence");
          if (!indexAsset) continue;
          const download = async (entry: Asset, limit: number) => {
            if (entry.size > limit || !entry.digest) return null;
            const data = await read(
              `/repos/${options.repository}/releases/assets/${entry.id}`,
              limit,
              true,
            );
            return data &&
              data.length === entry.size &&
              `sha256:${new Bun.CryptoHasher("sha256").update(data).digest("hex")}` ===
                entry.digest
              ? data
              : null;
          };
          const index = await download(indexAsset, indexLimit);
          if (!index) return refused("release index is unavailable");
          const parsed = readRelease(
            JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(index)),
          );
          if (
            parsed.kind !== "release" ||
            release.tag !== releaseTag(parsed.value)
          )
            return refused("release index is invalid");
          const archiveName = parsed.value.bundles[options.platform]?.archive;
          const selected = archiveName && asset(archiveName);
          const bundles = Object.values(parsed.value.bundles).map((bundle) => ({
            expected: bundle.digest,
            actual: asset(bundle.archive)?.digest,
          }));
          if (!selected || bundles.some(({ actual }) => actual === undefined))
            continue;
          if (signed && !evidenceAsset)
            return refused(
              "release.evidence is required for GitHub provenance",
            );
          if (bundles.some(({ expected, actual }) => expected !== actual))
            return refused("release asset digests do not match its index");
          const [evidence, archive] = await Promise.all([
            evidenceAsset
              ? download(evidenceAsset, evidenceLimit)
              : new Uint8Array(),
            download(selected, archiveLimit),
          ]);
          if (signed && !evidence?.length)
            return refused("release.evidence is missing or unreadable");
          if (!evidence || !archive?.length)
            return refused("release assets are unavailable");
          return {
            kind: "release",
            input: {
              ...options,
              commit: parsed.value.commit,
              index,
              evidence,
              requireAttestation: signed,
              signingRepository: repository.full_name,
              archive,
            },
            identity: identityOf(parsed.value),
          };
        }
        return refused(
          options.selection.kind === "tag"
            ? `release ${options.selection.tag} is unavailable`
            : `no complete release is available on the ${options.selection.channel} channel`,
        );
      } catch {
        return refused("release retrieval failed");
      }
    },
  };
}

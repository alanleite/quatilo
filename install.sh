#!/bin/sh

set -eu
LC_ALL=C
export LC_ALL
umask 077

repo=alanleite/quatilo
api=https://api.github.com/repos/$repo
docs=https://github.com/$repo/blob/main/docs/architecture/distribution.md

fail() {
  printf 'error: %s\n' "$*" >&2
  exit 1
}

warn() {
  printf 'warning: %s\n' "$*" >&2
}

platform_for_host() {
  supported='Supported platforms: Linux x64, Linux arm64 (glibc), and macOS arm64.'
  case "$(uname -s)/$(uname -m)" in
    Linux/x86_64|Linux/amd64) platform=linux-x64 ;;
    Linux/aarch64|Linux/arm64) platform=linux-arm64 ;;
    Darwin/arm64) platform=darwin-arm64 ;;
    Darwin/x86_64)
      [ "$(sysctl -n sysctl.proc_translated 2>/dev/null || true)" = 1 ] ||
        fail "macOS on Intel is unsupported. $supported"
      platform=darwin-arm64 ;;
    MINGW*|MSYS*|CYGWIN*|Windows*)
      fail "On Windows, run this script inside WSL2. See $docs#windows-through-wsl2" ;;
    *) fail "This operating system or CPU is unsupported. $supported" ;;
  esac
  case "$platform" in
    linux-*)
      libc=$(getconf GNU_LIBC_VERSION 2>/dev/null) ||
        fail 'Quatilo requires glibc on Linux; Alpine and other musl systems are unsupported.'
      case "$libc" in glibc\ *) ;; *) fail 'Quatilo requires glibc on Linux.' ;; esac
      ;;
  esac
}

download() {
  url=$1 destination=$2 accept=$3 limit=$4
  set -- -q -fsSL --proto '=https' --proto-redir '=https' --max-filesize "$limit" \
    -H "Accept: $accept" -o "$destination"
  if [ -f "$tmp/authorization" ]; then
    set -- "$@" -H "@$tmp/authorization"
  fi
  curl "$@" "$url"
}

asset_id() {
  jq -er --arg name "$1" '
    [.assets[] | select(.name == $name and .state == "uploaded") | .id] |
    select(length == 1) | .[0] | tostring | select(test("^[1-9][0-9]*$"))
  ' "$tmp/release"
}

stable_tag='^v(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})\.(0|[1-9][0-9]{0,8})$'

find_release() {
  if [ -n "$version" ]; then
    tag=$version
    download "$api/releases/tags/$tag" "$tmp/release" application/vnd.github+json 16777216 ||
      fail "Could not read release $tag. Private repositories require GH_TOKEN or GITHUB_TOKEN."
  else
    : >"$tmp/candidates"
    page=1
    while :; do
      download "$api/releases?per_page=100&page=$page" "$tmp/page" application/vnd.github+json 16777216 ||
        fail 'Could not list releases. Private repositories require GH_TOKEN or GITHUB_TOKEN.'
      count=$(jq -er 'select(type == "array") | length' "$tmp/page") ||
        fail 'GitHub returned an invalid release listing.'
      jq -c --arg archive "$archive" --arg pattern "$stable_tag" '
        .[] | select((.tag_name | type == "string") and (.tag_name | test($pattern))) |
        select(.draft == false and .prerelease == false and (.published_at | type == "string")) |
        select(any(.assets[]; .name == "release.json" and .state == "uploaded")) |
        select(any(.assets[]; .name == $archive and .state == "uploaded"))
      ' "$tmp/page" >>"$tmp/candidates" || fail 'GitHub returned an invalid release listing.'
      [ "$count" -lt 100 ] && break
      [ "$page" -lt 10 ] || fail 'Too many releases to select the newest; use --version.'
      page=$((page + 1))
    done
    jq -es 'max_by(.tag_name | ltrimstr("v") | split(".") | map(tonumber))' "$tmp/candidates" >"$tmp/release" ||
      fail "No Quatilo version is published for $platform yet."
    tag=$(jq -er '.tag_name' "$tmp/release")
  fi
  jq -e --arg tag "$tag" --arg stable "$stable_tag" '
    .tag_name == $tag and ($tag | test($stable)) and .draft == false and
    .prerelease == false and (.published_at | type == "string")
  ' "$tmp/release" >/dev/null || fail "$tag is not a published version."
  ref=refs/tags/$tag
}

read_commit() {
  commit=$(jq -er --arg tag "$tag" '
    select(.commit | type == "string" and test("^[0-9a-f]{40}$")) |
    select(.version == $tag) | .commit
  ' "$tmp/release.json") || fail "release.json does not identify $tag."
}

download_asset() {
  id=$(asset_id "$1") || fail "$tag does not have an unambiguous $1 asset. See $docs#verifying-a-download"
  download "$api/releases/assets/$id" "$tmp/$1" application/octet-stream "$2" ||
    fail "Could not download $1 for $tag."
}

verify_attestation() {
  gh attestation verify "$tmp/$1" --bundle "$tmp/release-evidence.jsonl" \
    --hostname github.com --repo "$repo" --signer-workflow "$repo/.github/workflows/release.yml" \
    --source-ref "$ref" --source-digest "$commit" --signer-digest "$commit" \
    --deny-self-hosted-runners ||
    fail "GitHub provenance verification failed for $1. See $docs#verifying-a-download"
}

main() {
  version=''
  left=$#
  while [ "$left" -gt 0 ]; do
    arg=$1
    shift
    left=$((left - 1))
    case "$arg" in
      -h|--help)
        printf '%s\n' 'Usage: sh install.sh [--version <vX.Y.Z>] [quatilo install options]' \
          'Installs the newest version by default; --version installs exactly vX.Y.Z.' \
          "Set QUATILO_ROOT to choose the installation root (default: \$HOME/quatilo)."
        return ;;
      --version)
        [ "$left" -gt 0 ] || fail "$arg needs a value."
        value=$1
        shift
        left=$((left - 1)) ;;
      --version=*) value=${arg#*=} ;;
      --channel|--channel=*)
        fail 'Quatilo publishes only versions; omit --channel, or use --version vX.Y.Z.' ;;
      --data|--data=*|--workspace|--workspace=*|--credentials|--credentials=*)
        fail "$arg is set by the installer. Use QUATILO_ROOT to choose the root." ;;
      *)
        set -- "$@" "$arg"
        continue ;;
    esac
    [ -z "$version" ] || fail '--version is given twice.'
    version=$value
  done

  platform_for_host
  root=${QUATILO_ROOT:-${HOME:?Set HOME}/quatilo}
  case "$root" in /*) ;; *) fail 'QUATILO_ROOT must be an absolute path.' ;; esac
  case "$root" in *[!A-Za-z0-9_./-]*) fail 'QUATILO_ROOT must use only letters, digits, and _ . / -.' ;; esac
  while [ "${root%/}" != "$root" ]; do root=${root%/}; done
  [ -n "$root" ] || fail 'QUATILO_ROOT cannot be /.'
  data=$root/install
  if [ -e "$data" ] || [ -L "$data" ]; then
    printf 'Installation directory already exists: %s\nTo update an installed version, run:\n  %s/current/quatilo upgrade --data %s\n' "$data" "$data" "$data"
    return
  fi

  if [ ! -d "$root/workspace" ] || [ ! -d "$root/credentials" ]; then
    for folder in "$root/workspace" "$root/credentials"; do
      if [ -e "$folder" ] || [ -L "$folder" ]; then
        fail "The root is partially initialized. Provide both workspace and credentials as directories in $root, or choose a fresh QUATILO_ROOT."
      fi
    done
  fi

  for tool in curl jq tar; do
    command -v "$tool" >/dev/null 2>&1 || fail "Install $tool first. See $docs#installing"
  done
  command -v gh >/dev/null 2>&1 ||
    fail "Install the GitHub CLI (gh) to verify release provenance: https://cli.github.com/. See $docs#verifying-a-download"
  if ! command -v sha256sum >/dev/null 2>&1 && ! command -v shasum >/dev/null 2>&1; then
    fail 'Install sha256sum or shasum to verify the archive digest.'
  fi
  if [ -n "$version" ]; then
    jq -nre --arg tag "$version" --arg stable "$stable_tag" '$tag | test($stable)' >/dev/null ||
      fail '--version must be vMAJOR.MINOR.PATCH.'
  fi
  if ! docker info >/dev/null 2>&1; then
    fail "Install and start Docker with access for this user: https://docs.docker.com/get-started/get-docker/. See $docs#installing"
  fi

  tmp=$(mktemp -d "${TMPDIR:-/tmp}/quatilo-install.XXXXXXXX")
  trap 'rm -rf "$tmp"' 0
  trap 'exit 1' HUP INT TERM

  token=${GH_TOKEN:-${GITHUB_TOKEN:-}}
  if [ -n "$token" ]; then
    case "$token" in *[!A-Za-z0-9_]*) fail 'Invalid GitHub token characters.' ;; esac
    printf 'Authorization: Bearer %s\n' "$token" >"$tmp/authorization"
  fi

  archive=quatilo-$platform.tar.gz
  find_release
  download_asset release.evidence 8388608
  cp "$tmp/release.evidence" "$tmp/release-evidence.jsonl" ||
    fail "Could not prepare release.evidence for verification."
  download_asset release.json 1048576
  read_commit
  verify_attestation release.json

  expected=$(jq -er --arg platform "$platform" --arg archive "$archive" '
    .bundles[$platform] | select(.archive == $archive) |
    .digest | select(test("^sha256:[0-9a-f]{64}$"))
  ' "$tmp/release.json") || fail "release.json does not identify the expected $platform bundle for $tag."
  download_asset "$archive" 1090519040
  if command -v sha256sum >/dev/null 2>&1; then
    actual=$(sha256sum <"$tmp/$archive")
  else
    actual=$(shasum -a 256 <"$tmp/$archive")
  fi
  [ "sha256:${actual%% *}" = "$expected" ] || fail "SHA-256 digest mismatch for $archive."
  verify_attestation "$archive"

  tar -xOf "$tmp/$archive" quatilo >"$tmp/quatilo" || fail "$archive does not contain the quatilo executable."
  chmod 700 "$tmp/quatilo"
  unset GH_TOKEN GITHUB_TOKEN
  if [ ! -d "$root/workspace" ] || [ ! -d "$root/credentials" ]; then
    "$tmp/quatilo" init "$root" </dev/null ||
      fail "Initialization failed. Choose a release with quatilo init, or provide workspace and credentials in $root."
  fi
  "$tmp/quatilo" install --data "$data" --workspace "$root/workspace" \
    --credentials "$root/credentials" "$@" </dev/null ||
    fail "Installation did not complete. See the CLI error above; files in $data are retained for diagnosis."

  bin=$HOME/.local/bin
  link=$bin/quatilo
  if [ "$(readlink "$link" 2>/dev/null || true)" != "$data/current/quatilo" ]; then
    if [ -e "$link" ] || [ -L "$link" ]; then
      warn "Left $link unchanged. Use $data/current/quatilo."
    elif ! mkdir -p "$bin" || ! ln -sn "$data/current/quatilo" "$link"; then
      warn "Could not link $link. Use $data/current/quatilo."
    fi
  fi
  case ":$PATH:" in
    *":$bin:"*) ;;
    *) warn "$bin is not on PATH. Add it to your shell profile: export PATH=\"\$HOME/.local/bin:\$PATH\"" ;;
  esac

  printf 'Installed Quatilo in %s.\n' "$data"
  printf 'For AI workflows, add your provider keys in %s/credentials.\n' "$root"
  printf 'For Studio sign-in and configuration, see %s#installing\n' "$docs"
  printf 'To update later, run:\n  %s/current/quatilo upgrade --data %s\n' "$data" "$data"
}

main "$@"

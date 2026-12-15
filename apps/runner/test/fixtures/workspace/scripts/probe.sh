#!/bin/sh
# Records what the session can do, as JSON in output/files/probe.json.
w() { if (echo x > "$1/.probe") 2>/dev/null; then rm -f "$1/.probe"; echo true; else echo false; fi; }
r() { if [ -r "$1" ]; then echo true; else echo false; fi; }
fs() { awk -v m="$1" '$2==m {print $3}' /proc/mounts | head -1; }
cg() { cat "/sys/fs/cgroup/$1" 2>/dev/null || echo unknown; }
caps=$(awk '/^CapEff/ {print $2}' /proc/self/status)
nnp=$(awk '/^NoNewPrivs/ {print $2}' /proc/self/status)
git_entries=$(find /run -iname .git 2>/dev/null | wc -l | tr -d ' ')
token=false
# Everything the session can read, but the workspace, which holds this script.
if grep -rqs "quatilo-e2e-token-not-a-secret" /run/repos /run/input /run/output /run/versions /run/secrets /tmp "$HOME" 2>/dev/null || env | grep -q "quatilo-e2e-token-not-a-secret"; then token=true; fi
net=false; if wget -q -T 5 -O /dev/null https://example.com 2>/dev/null; then net=true; fi
mkdir -p /run/output/files
cat > /run/output/files/probe.json <<JSON
{
  "user": "$(id -u):$(id -g)",
  "writable": {
    "versions": $(w /run/versions), "workspace": $(w /run/workspace), "input": $(w /run/input),
    "secrets": $(w /run/secrets/ai-providers), "root": $(w /usr), "etc": $(w /etc),
    "output": $(w /run/output), "tmp": $(w /tmp), "home": $(w "$HOME"),
    "repos": $(w /run/repos/web), "reposParent": $(w /run/repos)
  },
  "gitEntries": $git_entries,
  "tokenFound": $token,
  "libraryHash": "$(sha256sum /run/versions/brief/library/589d7b1a-8f06-4a77-89d5-680319a094c8/reference.png 2>/dev/null | cut -d ' ' -f 1)",
  "workspaceEnvReadable": $(r /run/workspace/.env),
  "filesystems": { "tmp": "$(fs /tmp)", "root": "$(fs /)" },
  "capEff": "$caps",
  "noNewPrivs": "$nnp",
  "limits": { "memory": "$(cg memory.max)", "pids": "$(cg pids.max)", "cpu": "$(cg cpu.max)" },
  "credentialsReadable": { "openrouter": $(r /run/secrets/ai-providers/openrouter), "opencodeGo": $(r /run/secrets/ai-providers/opencode-go) },
  "internet": $net
}
JSON
echo probed

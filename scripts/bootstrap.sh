#!/usr/bin/env bash
#
# IPMS one-shot install: clone to /opt/tool-table, then run the installer.
# Usage (no manual git needed):
#   curl -fsSL https://raw.githubusercontent.com/nox913106/net-tool-table/main/scripts/bootstrap.sh | sudo bash
#   # with options:
#   ... | sudo bash -s -- --https-port 443 --fqdn portal.example.com
#
set -euo pipefail

REPO="${TOOL_TABLE_REPO:-https://github.com/nox913106/net-tool-table.git}"
BRANCH="${TOOL_TABLE_BRANCH:-}"
DIR="${TOOL_TABLE_DIR:-/opt/tool-table}"

if [[ "$(id -u)" -ne 0 ]]; then
  echo "[error] Please run as root (sudo)." >&2
  exit 1
fi

if ! command -v git >/dev/null 2>&1; then
  echo "[*] Installing git..."
  apt-get update -qq && apt-get install -y -qq git
fi

if [[ -d "$DIR/.git" ]]; then
  echo "[*] $DIR exists; updating…"
  git config --global --add safe.directory "$DIR" 2>/dev/null || true
  git -C "$DIR" remote set-url origin "$REPO" 2>/dev/null || true
else
  echo "[*] git clone $REPO (${BRANCH:-main}) -> $DIR"
  FRESH=1
  git clone --quiet --branch "${BRANCH:-main}" "$REPO" "$DIR"
fi
git -C "$DIR" fetch --quiet --no-tags origin "+refs/heads/${BRANCH:-main}:refs/remotes/origin/${BRANCH:-main}"

# Without TOOL_TABLE_BRANCH: the newest version that passed the automated tests (the tag "latest"), not the tip of main
if [[ -n "$BRANCH" ]]; then
  TARGET="origin/$BRANCH"
elif git -C "$DIR" fetch --quiet --no-tags origin "+refs/tags/latest:refs/tool-table/tested"; then
  TARGET="refs/tool-table/tested^{commit}"
else
  echo "[error] $REPO has no tested version (tag \"latest\"). To install a branch as it is: TOOL_TABLE_BRANCH=main" >&2
  exit 1
fi
git -C "$DIR" checkout --quiet "${BRANCH:-main}" 2>/dev/null || git -C "$DIR" checkout --quiet -b "${BRANCH:-main}" "origin/${BRANCH:-main}"
if [[ -n "${FRESH:-}" ]]; then
  git -C "$DIR" reset --hard --quiet "$TARGET"
elif ! git -C "$DIR" merge --ff-only --quiet "$TARGET"; then
  echo "[warn] $DIR has local changes; resetting to $TARGET" >&2
  git -C "$DIR" reset --hard --quiet "$TARGET"
fi

cd "$DIR"
echo "[*] Running scripts/tool-table.sh install $*"
exec bash scripts/tool-table.sh install "$@"

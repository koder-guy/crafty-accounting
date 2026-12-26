#!/bin/bash
# Updates a Docker install of Crafty Accounting (made by install-docker.sh) to the newest version:
#
#   ~/crafty-accounting/update-docker.sh
#
# It saves a backup first, keeps your books and settings, and does nothing if you already have the
# newest version. It never makes a new install.
#
# This only fetches the newest install-docker.sh and runs it to update (CRAFTY_UPDATE=1): the work is
# all there, so a fix to it reaches the very next update instead of the one after.
#
# Optional settings, given as environment variables before the command:
#   CRAFTY_DIR             the install's folder (default: the one this script is in, else ~/crafty-accounting)
#   CRAFTY_SKIP_BACKUP=1   update without saving a backup first
#   CRAFTY_BRANCH          branch or tag to install, even if it's older (default: the latest release)
#   CRAFTY_REPO            GitHub repository to update from (default koder-guy/crafty-accounting)
#   CRAFTY_INSTALLER_URL   where to fetch install-docker.sh from, instead of that repository's main branch

set -euo pipefail

# Everything is in main, so bash has read the whole script before the update replaces this file.
main() {
  local dir="$HOME/crafty-accounting" here
  here="$(cd "$(dirname "${BASH_SOURCE[0]:-.}")" && pwd)"
  if grep -qs '^# Written by install-docker.sh' "$here/.env"; then dir="$here"; fi
  export CRAFTY_DIR="${CRAFTY_DIR:-$dir}" CRAFTY_UPDATE=1

  local url="${CRAFTY_INSTALLER_URL:-https://raw.githubusercontent.com/${CRAFTY_REPO:-koder-guy/crafty-accounting}/main/install-docker.sh}"
  INSTALLER="$(mktemp)"
  trap 'rm -f "$INSTALLER"' EXIT
  curl -fsSL "$url" -o "$INSTALLER" || fail "couldn't download the installer from $url. Nothing was changed."
  # Whole, and one that knows how to update.
  { bash -n "$INSTALLER" && grep -q CRAFTY_UPDATE "$INSTALLER"; } 2>/dev/null || fail "what $url sent isn't the installer. Nothing was changed."
  bash "$INSTALLER"
}

fail() { printf '\nError: %s\n' "$1" >&2; exit 1; }

main "$@"

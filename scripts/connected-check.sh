#!/usr/bin/env bash
set -euo pipefail
root=$PWD
version=$(python3 -c 'import json; print(json.load(open(".frontend-release/release.json"))["pointer"]["version"])')
probe_home=$(mktemp -d "$RUNNER_TEMP/probe.XXXXXX")
cd backend
sudo unshare --net -- bash -euc '
  ip link set lo up
  user=$1; group=$2; shift 2
  exec setpriv --reuid="$user" --regid="$group" --clear-groups --no-new-privs --bounding-set=-all "$@"
' isolated "$(id -u)" "$(id -g)" env -i PATH="$PATH" HOME="$probe_home" PYTHONDONTWRITEBYTECODE=1 \
  python3 -m infra.page.contract.probe --assets "$root/.frontend-release" --version "$version" \
  --journey "$root/acceptance/probe_browser.cjs" --chrome /opt/google/chrome/chrome \
  --report "$RUNNER_TEMP/compatibility.json"

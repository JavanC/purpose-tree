#!/usr/bin/env zsh
# release-verify.sh [x.y.z] — is that version (default: package.json's) what users get? Reads it back from the
# three places they get it from: GitHub's latest Release, npm's latest, and the skills that `npx skills add`
# installs, into a temp folder. Exit 0 only when all three are that version; else names what is missing.
# Changes nothing, so run it as often as you like. Waits for npm up to RELEASE_WAIT seconds (default 600):
# the Release's workflow needs a few minutes.
set -uo pipefail

DEV=${0:A:h:h}
REPO=JavanC/purpose-tree
VERSION=${1:-$(node -p 'require(process.argv[1]).version' "$DEV/package.json")}
WAIT=${RELEASE_WAIT:-600}
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
missing=()

# <name> <what it has> <what it should have> <what to do>
report() {
  if [[ "$2" == "$3" ]]; then echo "ok       $1: $2"; else echo "MISSING  $1: ${2:-no answer}, not $3. $4"; missing+=("$1"); fi
}

github=$(gh api "repos/$REPO/releases/latest" --jq .tag_name 2> "$TMP/gh") || github="no answer ($(tail -1 "$TMP/gh"))"
report GitHub "$github" "v$VERSION" "Make the Release: scripts/release.sh"
# npm follows the Release: without one there is nothing to wait for.
[[ "$github" == "v$VERSION" ]] || WAIT=0

run=""
while true; do
  npm=$(npm view purpose-tree@latest version --prefer-online 2> /dev/null) || npm="no answer"
  [[ "$npm" == "$VERSION" ]] && break
  run=$(gh run list --repo "$REPO" --workflow npm-publish.yml --branch "v$VERSION" --limit 1 --json status,conclusion,url --jq '.[] | (if (.conclusion // "") == "" then .status else .conclusion end) + " " + .url' 2> /dev/null)
  [[ "$run" == (failure|cancelled|timed_out|startup_failure|skipped)\ * ]] && break
  (( SECONDS >= WAIT )) && break
  if [[ "$run" == waiting\ * ]]; then echo "npm waits for a person to approve it: ${run#* }"; else echo "waiting for npm (it has $npm)"; fi
  sleep 15
done
if [[ "$run" == waiting\ * ]]; then next="A person has to approve it (Review deployments): ${run#* }. Then this script again"
else next="Workflow run: ${run:-none found}. Fix it, then: gh run rerun <run id> --repo $REPO, and this script again"; fi
report npm "$npm" "$VERSION" "$next"

# A home of its own: the installed skills on this machine stay as they are.
cache=$(npm config get cache)
mkdir -p "$TMP/home" "$TMP/project"
(cd "$TMP/project" && HOME="$TMP/home" npm_config_cache="$cache" DISABLE_TELEMETRY=1 GIT_TERMINAL_PROMPT=0 npx -y skills add "$REPO" -y) > "$TMP/npx" 2>&1 < /dev/null
files=("$TMP"/project/.agents/skills/*/SKILL.md(N))
if (( $#files )); then
  skills=$(node -e '
    const version = (f) => (require("fs").readFileSync(f, "utf8").split(/^---$/m)[1].match(/^metadata:\n {2}version: "(.+)"$/m) || [])[1] || "no version";
    console.log([...new Set(process.argv.slice(1).map(version))].join(", "));' $files)
else
  skills="nothing installed ($(tail -1 "$TMP/npx"))"
fi
report skills "$skills" "$VERSION" "Is the release commit on the public repo's main? Install log: npx skills add $REPO"

if (( $#missing )); then echo "$VERSION is not fully out; missing: ${(j:, :)missing}"; exit 1; fi
echo "$VERSION is out: GitHub, npm and npx skills add ($#files skills) all have it"

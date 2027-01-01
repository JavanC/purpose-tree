#!/usr/bin/env zsh
# release.sh — release what is on the public dev branch: dev → main, tag, GitHub Release, npm.
#   scripts/release.sh
#       Checks the tip of origin/dev (new version, changelog, tests, npm package, privacy scan) and shows what goes
#       out. Changes nothing anywhere. In a terminal it then asks for the tag to go on; elsewhere it stops and
#       names the commit that a person has to approve. Running it again only shows it again.
#   scripts/release.sh --approved <commit>
#       <commit> is the one the person named; it must be the one shown last, and main as it was then. Moves main to it with its tag, makes the GitHub Release (its workflow
#       publishes to npm once a person approved it on GitHub), and runs release-verify.sh. Safe to run again after a cut.
# main only ever moves forward to a commit of dev, so what people install is the commit that was tested, with
# everybody's commits under their own names.
# The version is package.json's, the same number for the tag, the GitHub Release, the changelog
# heading and npm. A number that is already released stops the script.
set -euo pipefail
unset GIT_COMMITTER_NAME GIT_COMMITTER_EMAIL # they would win over user.email, which is checked below

HERE=${0:A:h}
cd "$HERE/.."
REPO=JavanC/purpose-tree
SHOWN=$(git rev-parse --git-path release-shown) # the commit a person was last shown, and main at that time

log() { echo "[$(date '+%Y-%m-%d %H:%M:%S')] $*"; }
stop() { log "$1"; exit 1; }
# The text under "### <tag>" in the README of a commit.
notes_of() { git show "${1}:README.md" | awk -v h="### $2" '$0 == h {f = 1; next} f && /^### / {exit} f'; }
version_of() { git show "${1}:package.json" | node -p 'JSON.parse(require("fs").readFileSync(0, "utf8")).version'; }
# The commit of a tag on the remote; empty when it has none.
remote_tag() { git ls-remote --tags origin "refs/tags/$1" "refs/tags/$1^{}" | awk '{sha = $1} END {print sha}'; }

environment() { gh api "repos/$REPO/environments/npm" --jq "$1" 2>/dev/null; }
# Who has to approve the npm publish on GitHub. Nobody when administrators may go past it, or when GitHub does not
# say that they may not: the workflow could then publish with no approval.
approvers() {
  local who
  who=$(environment 'select(.can_admins_bypass == false) | [.protection_rules[]?.reviewers[]?.reviewer | .login // .slug] | join(", ")') || who=""
  [[ -n "$who" ]] || return 1
  print -r -- "$who"
}
NO_APPROVER="npm could get this without an approval, or GitHub could not be asked. A person sets it: $REPO on GitHub, Settings, Environments, the environment \"npm\": Required reviewers has somebody in it, and \"Allow administrators to bypass configured protection rules\" is off (.claude/skills/release/SKILL.md)"

publish() {
  local sha=$1 tag there notes shown
  [[ "$sha" =~ '^[0-9a-f]{40}$' ]] && git cat-file -e "${sha}^{commit}" 2>/dev/null || stop "'$sha' is not a commit here; run scripts/release.sh and have a person look at what it shows"
  tag="v$(version_of "$sha")"
  there=$(remote_tag "$tag") || stop "could not list the tags of the public repo (offline?)"
  # Looked at again, unless the Release that starts the workflow is out already.
  approvers > /dev/null || gh release view "$tag" --repo "$REPO" > /dev/null 2>&1 || stop "$NO_APPROVER"
  if [[ "$there" == "$sha" ]]; then
    log "$tag is pushed already"
  else
    [[ -z "$there" ]] || stop "$tag is already released, from another commit"
    shown=(${=$(cat "$SHOWN" 2>/dev/null)}) || shown=()
    [[ "${shown[1]:-}" == "$sha" ]] || stop "$sha is not the commit that was shown last; run scripts/release.sh again and have a person look at it"
    git fetch -q origin || stop "could not reach the public repo"
    # What the person saw was the difference to that main.
    [[ "${shown[2]:-}" == "$(git rev-parse refs/remotes/origin/main)" ]] || stop "the public main has moved since that commit was shown; run scripts/release.sh again and have a person look at it"
    git merge-base --is-ancestor "$sha" refs/remotes/origin/dev || stop "$sha is not on the public dev any more; run scripts/release.sh again"
    git tag -d "$tag" > /dev/null 2>&1 || true
    git tag -a "$tag" -m "$tag" "$sha"
    # Not a forced push: a main that has moved on refuses it, and then the tag stays here too.
    git push -q --atomic origin "${sha}:refs/heads/main" "refs/tags/$tag" || { git tag -d "$tag" > /dev/null; stop "push refused, nothing is released. If the public main has moved on, run scripts/release.sh again"; }
    log "main is at $tag"
  fi
  if gh release view "$tag" --repo "$REPO" > /dev/null 2>&1; then
    log "the GitHub Release $tag is there already"
  else
    notes=$(mktemp); notes_of "$sha" "$tag" > "$notes"
    gh release create "$tag" --repo "$REPO" --verify-tag --latest --title "$tag" --notes-file "$notes" || stop "$tag is pushed but has no GitHub Release, so npm has nothing either. Go on with: scripts/release.sh --approved $sha"
    log "made the GitHub Release $tag"
  fi
  "$HERE/release-verify.sh" "${tag#v}"
}

if [[ "${1:-}" == --approved ]]; then publish "${2:-}"; exit; fi
[[ $# -eq 0 ]] || stop "usage: scripts/release.sh | scripts/release.sh --approved <commit>"

git fetch -q origin || stop "could not reach the public repo"
SHA=$(git rev-parse -q --verify refs/remotes/origin/dev) || stop "the public repo has no dev branch"
MAIN=$(git rev-parse -q --verify refs/remotes/origin/main) || stop "the public repo has no main branch"
[[ "$SHA" != "$MAIN" ]] || { log "main has everything that is on dev; nothing to release. Is the last release complete? scripts/release-verify.sh"; exit 0; }
git merge-base --is-ancestor "$MAIN" "$SHA" || stop "the public main has commits that dev does not:
$(git log --format='  %H %an: %s' "$SHA..$MAIN")
Merge main into dev with a pull request, then run this again."
# What runs here should be what is looked at: this script comes from the release too.
git diff --quiet "$SHA" -- scripts || stop "the scripts here are not those of origin/dev; check out dev, pull, and run this again"

VERSION=$(version_of "$SHA")
[[ "$VERSION" =~ '^[0-9]+\.[0-9]+\.[0-9]+$' ]] || stop "package.json version is '$VERSION', not x.y.z"
TAG="v$VERSION"
THERE=$(remote_tag "$TAG") || stop "could not list the tags of the public repo (offline?)"
[[ -z "$THERE" ]] || stop "$TAG is already released (the public repo has that tag); set the next version in package.json (npm version <x.y.z> --no-git-tag-version)"
if NPM_VERSIONS=$(npm view purpose-tree versions --json 2>/dev/null); then
  [[ "$NPM_VERSIONS" != *"\"$VERSION\""* ]] || stop "npm already has purpose-tree $VERSION; set the next version in package.json (npm version <x.y.z> --no-git-tag-version)"
else
  log "could not ask npm which versions it has; check that $VERSION is new before you approve"
fi
[[ "$(notes_of "$SHA" "$TAG")" == *[^[:space:]]* ]] || stop "README.md has no '### $TAG' changelog section with text in it"

APPROVER=$(approvers) || stop "$NO_APPROVER"

# The tag carries the name and address of whoever runs this.
EMAIL=$(git config user.email || true)
[[ "$EMAIL" == *@users.noreply.github.com ]] || stop "user.email of this clone is '$EMAIL'; set a GitHub noreply address before releasing"

# Every commit was scanned when it was pushed from here; those merged on GitHub were not.
node "$HERE/privacy-scan.cjs" --range "$MAIN..$SHA" || stop "the privacy scan stops this release"
log "privacy scan passed"

# Tests must pass on exactly what will be released: a checkout of that commit.
WORK=$(mktemp -d)
trap 'git worktree remove --force "$WORK/tree" > /dev/null 2>&1; rm -rf "$WORK"' EXIT
git worktree add -q --detach "$WORK/tree" "$SHA"
TESTS=("$WORK"/tree/skills/*/tests/*.test.cjs(N) "$WORK"/tree/scripts/tests/*.test.cjs(N))
if (( $#TESTS )); then
  TESTLOG=$(mktemp)
  (cd "$WORK/tree" && node --test $TESTS) > "$TESTLOG" 2>&1 || stop "tests failed: $(grep -oE '[^ /]+\.test\.cjs' "$TESTLOG" | sort -u | tr '\n' ' ')(output: $TESTLOG)"
fi
log "tests passed"

# What a user does first. The security check of skills.sh is not part of it: it knows only what is public already.
CACHE=$(npm config get cache)
mkdir -p "$WORK/home" "$WORK/project"
(cd "$WORK/project" && HOME="$WORK/home" npm_config_cache="$CACHE" DISABLE_TELEMETRY=1 npx -y skills@latest add "$WORK/tree") > "$WORK/npx" 2>&1 < /dev/null || stop "it could not be installed: $(tail -3 "$WORK/npx")"
INSTALLED=("$WORK"/project/.agents/skills/*/SKILL.md(N))
(( $#INSTALLED )) || stop "it could not be installed, though the skills CLI said nothing: $(tail -3 "$WORK/npx")"
log "installed $#INSTALLED skills in an empty folder"

PACK=$(cd "$WORK/tree" && npm pack --dry-run --json 2>/dev/null) || stop "npm pack failed; try it: npm pack --dry-run"
PACKED=$(print -r -- "$PACK" | node -e '
  const files = Object.values(JSON.parse(require("fs").readFileSync(0, "utf8")))[0].files.map((f) => f.path);
  const extra = files.filter((f) => !/^(skills\/|(package\.json|README\.md|LICENSE)$)/.test(f));
  if (extra.length) { console.log(extra.join(" ")); process.exit(1); }
  console.log(files.length);') || stop "the npm package would hold more than skills/: $PACKED"

echo
echo "=== $TAG: commits that go from dev to main ==="
git --no-pager log --reverse --format='%h %an: %s' "$MAIN..$SHA"
echo
echo "=== $TAG: files that change in $REPO ==="
git --no-pager diff --stat=120 "$MAIN" "$SHA"
echo
echo "=== $TAG: the GitHub Release says ==="
notes_of "$SHA" "$TAG"
echo "=== npm: purpose-tree $VERSION, $PACKED files, published by the Release's workflow after $APPROVER approves it on GitHub ==="
ALONE=$(environment '[.protection_rules[]? | select(.prevent_self_review == true) | .reviewers[]?] | if length == 1 and .[0].type == "User" then .[0].reviewer.login else empty end') || ALONE=""
[[ -z "$ALONE" ]] || log "note: Prevent self-review is on and $ALONE is the only approver, so nobody can approve a release made with that account. Turn it off, or add another approver"
echo
print -r -- "$SHA $MAIN" > "$SHOWN"
log "nothing is released yet. The full diff: git diff $MAIN $SHA"
if [[ -t 0 ]]; then
  read -r "answer?Type $TAG to release it, anything else to stop: "
  [[ "$answer" == "$TAG" ]] || { log "stopped; nothing is released"; exit 1; }
  publish "$SHA"
else
  # Not a line to run as it is: this script cannot tell who runs it, so the commit has to come from the person.
  log "STOP here. A person has to look at this and name the commit they approve: $SHA"
  log "Only with their answer: scripts/release.sh --approved <the commit they named>"
fi

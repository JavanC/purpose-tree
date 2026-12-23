#!/usr/bin/env zsh
# open-pr.sh "<title>" <file with the description> — for maintainers: open a pull request of the current branch
# into dev, after the privacy scan of its title, description and branch name. The push before it scans the commits
# (scripts/privacy-scan.cjs). Contributors just use GitHub.
set -euo pipefail
HERE=${0:A:h}
[[ $# -eq 2 && -n "$1" && -f "$2" ]] || { echo 'usage: scripts/open-pr.sh "<title>" <file with the description>'; exit 2; }
branch=$(git symbolic-ref --short HEAD)
[[ "$branch" != (dev|main) ]] || { echo "you are on $branch; a pull request comes from a branch of its own"; exit 2; }

node "$HERE/privacy-scan.cjs" --installed
# The scanned copy is the one that is sent.
text=$(mktemp); trap 'rm -f "$text"' EXIT
cp "$2" "$text"
{ print -r -- "$branch"; print -r -- "$1"; cat "$text"; } | node "$HERE/privacy-scan.cjs" --text -

git push -u origin "$branch"
gh pr create --repo JavanC/purpose-tree --base dev --head "$branch" --title "$1" --body-file "$text"

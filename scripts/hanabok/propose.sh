#!/usr/bin/env bash
set -euo pipefail
branch=automation/hanabok-packages
bot="$APP_SLUG[bot]"
gh auth setup-git
git fetch origin refs/heads/main:refs/remotes/origin/main
if [[ $(git rev-parse origin/main) != "$GITHUB_SHA" ]]; then
  echo "::error::main changed during verification. Run synchronization again."
  exit 1
fi

git add -- products.json frontend/package.json frontend/package-lock.json frontend/vendor/
tree=$(git write-tree)
parents=(-p "$GITHUB_SHA")
previous="refs/remotes/origin/$branch"
if git show-ref --verify --quiet "$previous"; then
  last=$(git rev-parse "$previous")
  # Each generated tip records its base and exact tree. Never overwrite a manual edit.
  test "$(git log -1 --format=%an "$last")" = "$bot"
  test "$(git log -1 --format=%s "$last")" = "Hanabok packages $(git rev-parse "$last^1") $(git rev-parse "$last^{tree}")"
  if [[ $(git rev-parse "$last^{tree}") == "$tree" && $(git rev-parse "$last^1") == "$GITHUB_SHA" ]]; then
    echo "Candidate already pushed"
    unchanged=true
  elif ! git merge-base --is-ancestor "$last" "$GITHUB_SHA"; then
    parents+=(-p "$last")
  fi
fi

if [[ -z "${unchanged:-}" ]]; then
  git config user.name "$bot"
  git config user.email "$bot@users.noreply.github.com"
  commit=$(git commit-tree "$tree" "${parents[@]}" -m "Hanabok packages $GITHUB_SHA $tree")
  git push origin "$commit:refs/heads/$branch"
fi

title="Update Hanabok web packages"
body=$(jq -r 'to_entries[] | "- \(.key) \(.value.version) (\(.value.commit))"' products.json)
body+=$'\n\n'"Integration checks passed on $GITHUB_SHA. Review before merging. No deployment."
body+=$'\n'"$GITHUB_SERVER_URL/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID"
number=$(gh pr list --base main --head "$branch" --state open --json number --jq '.[0].number // empty')
if [[ -z "$number" ]]; then
  gh pr create --base main --head "$branch" --title "$title" --body "$body"
elif [[ -z "${unchanged:-}" ]]; then
  gh api --method PATCH "repos/$GITHUB_REPOSITORY/pulls/$number" -f body="$body" --silent
else
  echo "SKIPPED: existing PR #$number"
fi

#!/usr/bin/env bash
set -euo pipefail

fail() {
  echo "::error::$*" >&2
  exit 1
}

package=${1:?Missing package}
[[ $(git rev-parse HEAD) == "$GITHUB_SHA" ]] || fail "Unexpected checkout"
case "$GITHUB_EVENT_NAME" in
  workflow_dispatch)
    [[ $GITHUB_REF == refs/heads/master ]] || fail "Run this workflow from master."
    case "$BUMP" in
      current) ;;
      patch|minor|major)
        npm version "$BUMP" --no-git-tag-version
        git add -- package.json
        ;;
      *) fail "Unknown version bump" ;;
    esac
    ;;
  push) BUMP=current ;;
  *) fail "Unexpected release event" ;;
esac

name=$(node -p "require('./package.json').name")
version=$(node -p "require('./package.json').version")
[[ $name == "@rozsazoltan/$package" ]] || fail "Unexpected package: $name"
tag="$package-v$version"
ref="refs/tags/$tag"
git check-ref-format "$ref"
git fetch --tags origin

if [[ $GITHUB_EVENT_NAME == push ]]; then
  [[ $GITHUB_REF == "$ref" ]] || fail "Tag does not match $name@$version"
fi

if git show-ref --verify --quiet "$ref"; then
  release=$(git rev-parse "$ref^{commit}")
  if [[ $BUMP == current ]]; then
    [[ $release == "$GITHUB_SHA" ]] || fail "$tag points to a different commit"
  else
    # Re-run jobs checks out the original SHA and keeps the original run ID.
    [[ $(git show -s --format=%P "$release") == "$GITHUB_SHA" &&
       $(git show -s --format=%T "$release") == "$(git write-tree)" &&
       $(git show -s --format=%b "$release") == "Release-Run: ${GITHUB_RUN_ID:?}" ]] ||
      fail "$tag does not belong to this release run"
    git switch --detach "$release"
  fi
  echo "Reusing $tag at $release"
elif [[ $GITHUB_EVENT_NAME == push ]]; then
  fail "Missing release tag $tag"
elif [[ $BUMP == current ]]; then
  git push origin "HEAD:$ref"
else
  git commit -m "chore($package): release v$version" -m "Release-Run: ${GITHUB_RUN_ID:?}"
  git push --atomic origin HEAD:refs/heads/master "HEAD:$ref"
fi

# Both packages already exist. A failed lookup is not evidence of an unpublished version.
versions=$(npm view "$name" versions --json --registry=https://registry.npmjs.org)
published=$(node -e '
  const versions = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
  if (!Array.isArray(versions) || !versions.length || !versions.every(v => typeof v === "string" && v)) {
    throw new Error("Invalid npm version list");
  }
  console.log(versions.includes(process.argv[1]));
' "$version" <<< "$versions")
if [[ $published == true ]]; then
  echo "$name@$version is already published; skipping npm publish."
else
  echo 'publish=true' >> "$GITHUB_OUTPUT"
fi

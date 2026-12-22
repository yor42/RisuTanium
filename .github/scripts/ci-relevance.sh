#!/usr/bin/env bash
# Decides whether a change needs the heavy CI jobs (unit tests, type check and build, server smoke test).
#
#   ci-relevance.sh paths [-0]   changed paths on stdin, newline-separated (-0: NUL-separated)
#   ci-relevance.sh git EVENT    the diff of the checked-out commit, as the CI "changes" job runs it
#
# Prints "relevant=true|false", "reason=<fixed text>", "android=true|false" and "guard=true|false"; the CI job appends all four
# to GITHUB_OUTPUT.
# guard=true (which implies relevant=true) means a path the write-guard job exercises changed: .claude/scripts, .claude/settings.json
# or anything under .github. A change made only of Markdown, even under those trees, is light, so it prints guard=false. Any doubt that makes relevant=true
# also makes guard=true.
# android=true (which implies relevant=true) means a path the Android JVM unit tests build from changed: the Android
# project, the Rust manifest, lock and Tauri config that decide its generated files and crates, src-tauri/src/lib.rs (which
# NativeStreamsLinkageTest reads), the prepare script and the
# workflow itself. Any doubt that makes relevant=true also makes android=true.
# A change is light only when every changed path is Markdown, under Agents/, or under docs/ outside
# docs/design/ (tests read its theme sheets, validator scripts and fixtures, so it stays relevant). Anything else, an
# empty list, or any doubt prints relevant=true: a needless full run costs minutes, a skipped run on
# code is a false green. Path names come from the pull request, so they never reach the output raw.

set -u

emit() {
  printf 'relevant=%s\nreason=%s\nandroid=%s\nguard=%s\n' "$1" "$2" "${3:-true}" "${4:-true}"
}

is_android() {
  case "$1" in
    src-tauri/gen/android/* | src-tauri/Cargo.toml | src-tauri/Cargo.lock | src-tauri/tauri.conf.json) return 0 ;;
    src-tauri/src/lib.rs) return 0 ;;
    .github/scripts/android-prepare.mjs | .github/workflows/ci.yml) return 0 ;;
    *) return 1 ;;
  esac
}

is_guard() {
  case "$1" in
    .claude/scripts/* | .claude/settings.json | .github/*) return 0 ;;
    *) return 1 ;;
  esac
}

is_light() {
  case "$1" in
    # Tests collect, import or read files under these roots (Agents/Tools/*.test.mjs and its data, README.md assertions
    # under src and theme-packs), so a change there is never light, Markdown included.
    Agents/Tools/* | src/* | theme-packs/*) return 1 ;;
    *.md) return 0 ;;
    docs/design/*) return 1 ;;
    docs/* | Agents/*) return 0 ;;
    *) return 1 ;;
  esac
}

# Reads paths from stdin; $1 is the read delimiter ('' for NUL, newline otherwise).
classify() {
  local delim=$1 path total=0 first='' android=false guard=false
  while IFS= read -r -d "$delim" path || [ -n "$path" ]; do
    [ -n "$path" ] || continue
    total=$((total + 1))
    if is_android "$path"; then android=true; fi
    if is_guard "$path"; then guard=true; fi
    if [ -z "$first" ] && ! is_light "$path"; then
      first=$(printf '%s' "$path" | tr -c 'A-Za-z0-9._/@+-' '?' | cut -c1-120)
    fi
    path=''
  done
  if [ "$total" -eq 0 ]; then
    emit true 'no changed paths listed'
  elif [ -n "$first" ]; then
    emit true "changes outside docs, Agents and Markdown, first: $first" "$android" "$guard"
  else
    emit false "only docs, Agents and Markdown changed ($total paths)" false false
  fi
}

mode_git() {
  local event=${1:-} list
  case "$event" in
    pull_request)
      git rev-parse --verify -q 'HEAD^1' > /dev/null 2>&1 || { emit true 'checked-out commit has no first parent'; return; }
      [ -n "${PR_HEAD_SHA:-}" ] && [ "$(git rev-parse --verify -q 'HEAD^2' 2> /dev/null)" = "$PR_HEAD_SHA" ] ||
        { emit true 'checked-out commit is not the merge of the pull request head'; return; }
      ;;
    push)
      [ -n "${PUSH_BEFORE:-}" ] && [ "$(git rev-parse --verify -q 'HEAD^1' 2> /dev/null)" = "$PUSH_BEFORE" ] ||
        { emit true 'push is not a single step on the previous tip'; return; }
      ;;
    *) emit true "event ${event:-unset} always runs everything"; return ;;
  esac
  list=$(mktemp) || { emit true 'no temporary file'; return; }
  if ! git diff --name-only -z --no-renames 'HEAD^1' 'HEAD' > "$list" 2> /dev/null; then
    rm -f "$list"
    emit true 'git diff failed'
    return
  fi
  classify '' < "$list"
  rm -f "$list"
}

case "${1:-}" in
  paths)
    if [ "${2:-}" = '-0' ]; then classify '' ; else classify $'\n'; fi
    ;;
  git) mode_git "${2:-}" ;;
  *) emit true 'usage: ci-relevance.sh paths [-0] | git EVENT' ;;
esac

#!/usr/bin/env bash
# A fake `gh` for workflowArtifactGuard.test.ts. It serves canned pages of the Actions artifacts API
# ($FAKE_GH_STATE/page-*.json) through the caller's own --jq filter, the way `gh api --paginate --jq`
# applies it to each page, and records every call and every DELETE in $FAKE_GH_STATE.
set -u
state="$FAKE_GH_STATE"
echo "$*" >> "$state/calls.log"

if [ "${1:-}" = "api" ] && [ "${2:-}" = "--paginate" ] && [ "${4:-}" = "--jq" ]; then
  if [ "${FAKE_GH_FAIL:-}" = "list" ]; then
    echo "HTTP 401: Bad credentials (https://api.github.com/)" >&2
    exit 1
  fi
  for page in "$state"/page-*.json; do
    [ -e "$page" ] || continue
    jq -r "$5" "$page"
  done
  exit 0
fi

if [ "${1:-}" = "api" ] && [ "${2:-}" = "--method" ] && [ "${3:-}" = "DELETE" ]; then
  if [ "${FAKE_GH_FAIL:-}" = "delete" ]; then
    echo "HTTP 403: Resource not accessible by integration" >&2
    exit 1
  fi
  echo "${4##*/}" >> "$state/deleted"
  exit 0
fi

echo "unexpected gh call: $*" >&2
exit 99

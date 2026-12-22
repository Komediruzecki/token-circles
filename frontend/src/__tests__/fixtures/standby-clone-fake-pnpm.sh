#!/usr/bin/env bash
# A fake `pnpm exec wrangler …` for standbyCloneStep.test.ts, which runs deploy-worker.yml's standby
# clone step against it. It answers the five wrangler calls the step makes and records them in
# $FAKE_STATE. Like the real wrangler, `d1 export` prints a download link to the dump and a failed
# import quotes SQL, so the test can prove neither reaches the job log. Like the real D1, it refuses a
# dump whose rows stand before a table, or before the row they point at. Every value is invented.
set -u
if [ "${1:-}" != "exec" ] || [ "${2:-}" != "wrangler" ]; then
  echo "unexpected pnpm call: $*" >&2
  exit 97
fi
shift 2
state="$FAKE_STATE"
echo "$*" >> "$state/calls.log"

case "${1:-} ${2:-}" in
  "d1 export")
    out=""
    prev=""
    for arg in "$@"; do
      if [ "$prev" = "--output" ]; then out="$arg"; fi
      prev="$arg"
    done
    echo "You can also download your export from the following URL manually. This link will be valid for one hour: ${SIGNED_URL_CANARY}"
    if [ "${FAKE_FAIL:-}" = "export" ]; then
      echo "Export failed; the link above was ${SIGNED_URL_CANARY}" >&2
      exit 1
    fi
    if [ "${FAKE_FAIL:-}" = "order" ]; then
      printf '%s' "${SQL_CANARY%??}" > "$out"
    else
      printf '%s\n' 'CREATE TABLE users (id, password_hash, household_id REFERENCES households(id));' \
        "$SQL_CANARY" 'CREATE TABLE households (id);' 'INSERT INTO households VALUES(1);' > "$out"
    fi
    echo "Downloaded the export to ${out}"
    ;;
  "d1 create")
    echo "$3" > "$state/created"
    echo "Created D1 database '$3'"
    ;;
  "d1 list")
    created="$(cat "$state/created")"
    printf '[{"uuid":"%s","name":"finance-manager"},{"uuid":"%s","name":"finance-manager-backup-7-1"},{"uuid":"%s","name":"finance-manager-backup-3-1"},{"uuid":"%s","name":"%s"}]\n' \
      "$FAKE_PROD_ID" "$FAKE_RESTORED_ID" "$FAKE_OLD_ID" "$FAKE_NEW_ID" "$created"
    ;;
  "d1 execute")
    file=""
    prev=""
    for arg in "$@"; do
      case "$arg" in --file=*) file="${arg#--file=}" ;; esac
      prev="$arg"
    done
    if [ -n "$file" ]; then
      echo "$file" > "$state/dump-path"
      if [ -s "$file" ]; then echo yes > "$state/dump-present-at-import"; fi
      if [ "${FAKE_HANG:-}" = "import" ]; then
        echo "$$" > "$state/hang.pid"
        exec sleep 30
      fi
      echo "Executing: ${SQL_CANARY}"
      if sed '1,/^INSERT/d' "$file" | grep -q '^CREATE TABLE'; then
        echo "Error: no such table: main.households, near \"${SQL_CANARY}\"" >&2
        exit 1
      fi
      if sed '1,/^INSERT INTO users/d' "$file" | grep -q '^INSERT INTO households'; then
        echo "Error: FOREIGN KEY constraint failed, near \"${SQL_CANARY}\"" >&2
        exit 1
      fi
      if [ "${FAKE_FAIL:-}" = "import" ]; then
        echo "Error: near \"${SQL_CANARY}\": syntax error" >&2
        exit 1
      fi
      echo "Imported."
    else
      dump="$(cat "$state/dump-path" 2>/dev/null || true)"
      if [ -n "$dump" ] && [ -e "$dump" ]; then echo yes > "$state/dump-present-at-verify"; fi
      users=3
      if [ "${FAKE_FAIL:-}" = "verify" ]; then users=0; fi
      printf '[{"results":[{"users":%s}],"success":true,"meta":{}}]\n' "$users"
    fi
    ;;
  "d1 delete")
    echo "$3" >> "$state/deleted"
    echo "Deleted '$3'"
    ;;
  *)
    echo "unexpected wrangler call: $*" >&2
    exit 98
    ;;
esac

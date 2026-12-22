#!/usr/bin/env bash
# Creates and fills the tables behind the dashboard.
# Every table it touches starts with nye_, and it drops those first, so it is safe to re-run.
set -euo pipefail

QDB_URL="${QDB_URL:-http://localhost:9000}"
SQL_DIR="$(cd "$(dirname "$0")" && pwd)/sql"

run() {
  local resp
  resp=$(curl -sS -G "$QDB_URL/exec" --data-urlencode "query=$1")
  if [[ "$resp" == *'"error"'* ]]; then
    echo "QuestDB returned an error:" >&2
    echo "$resp" >&2
    exit 1
  fi
}

scalar() {
  curl -sS -G "$QDB_URL/exec" --data-urlencode "query=$1" | sed -E 's/.*"dataset":\[\[([0-9]+).*/\1/'
}

wait_for() {
  local query="$1" expected="$2" label="$3"
  for _ in $(seq 1 60); do
    if [[ "$(scalar "$query")" == "$expected" ]]; then
      return 0
    fi
    sleep 1
  done
  echo "Timed out waiting for $label" >&2
  exit 1
}

echo "Waiting for QuestDB at $QDB_URL"
curl -sf --retry 60 --retry-delay 1 --retry-all-errors -o /dev/null "$QDB_URL/exec?query=SELECT%201"

echo "Dropping previous nye_ tables, if any"
for t in nye_market_data nye_trades nye_cities; do
  run "DROP TABLE IF EXISTS $t"
done

for f in "$SQL_DIR"/*.sql; do
  echo "Running $(basename "$f")"
  run "$(cat "$f")"
  # The order book is built from the countdown-hour trades, so wait until the
  # WAL has applied them before going on.
  if [[ "$(basename "$f")" == 02_* ]]; then
    wait_for "SELECT count() FROM nye_trades WHERE ts IN '2026-12-31T23'" 3600 "the countdown-hour trades"
  fi
done

wait_for "SELECT count() FROM nye_market_data" 3600 "the order book snapshots"
echo "Done. Open $QDB_URL and import notebook/happy-new-year-2027.json"

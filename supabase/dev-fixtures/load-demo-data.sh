#!/usr/bin/env bash
# Demo_Load_Command (ui-shell task 13.2). TEST ONLY, development only.
# Loads supabase/dev-fixtures/demo-data.sql into the LOCAL Supabase database
# through the psql inside the database container. No host psql, no password.
#
# usage: bash supabase/dev-fixtures/load-demo-data.sh <creator_email>
set -euo pipefail

container="supabase_db_the-constructors"
fixture="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/demo-data.sql"

if [ "$#" -lt 1 ] || [ -z "${1:-}" ]; then
  echo "usage: load-demo-data.sh <creator_email>" >&2
  exit 1
fi
creator_email="$1"

running="$(docker inspect -f '{{.State.Running}}' "$container" 2>/dev/null || true)"
if [ "$running" != "true" ]; then
  echo "Cannot reach the local database: container $container is not running or does not exist. Start it with 'npx supabase start'." >&2
  exit 1
fi

# The email is one argv element for psql (-v name=value), never part of a shell
# or SQL string; the fixture quotes it with :'creator_email'.
if ! docker exec -i "$container" psql -U postgres -d postgres \
  -v ON_ERROR_STOP=1 --single-transaction \
  -v "creator_email=$creator_email" < "$fixture"; then
  echo "Load failed against container $container." >&2
  exit 1
fi

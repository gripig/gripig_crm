#!/usr/bin/env bash
# Loads variables from .env and overrides any inherited (stale) values,
# then executes the given command. Used by dev/db scripts so that the app
# and Prisma always connect to the correct database.
set -euo pipefail
DIR="$(cd "$(dirname "$0")/.." && pwd)"
if [ -f "$DIR/.env" ]; then
  set -a
  # shellcheck disable=SC1091
  source "$DIR/.env"
  set +a
fi

# Защита от «протухшего» окружения: если DATABASE_URL пришёл извне или из .env
# как SQLite (file:) — при этом проект работает на встроенном PostgreSQL —
# подставляем корректный dev-URL (кластер уже создан scripts/pg-up.sh).
if [[ "${DATABASE_URL:-}" == file:* && -f "$DIR/db/pgdata/PG_VERSION" ]]; then
  export DATABASE_URL="postgresql://crm:crmdev@127.0.0.1:5433/crm"
fi

exec "$@"

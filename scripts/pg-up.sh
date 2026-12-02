#!/usr/bin/env bash
# Bootstrap for development PostgreSQL (embedded binaries, no root required).
# Production uses Docker Compose with postgres:16 — same provider and schema.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
BIN="$PROJECT_DIR/db/pgbin/bin"
DATA="$PROJECT_DIR/db/pgdata"
LOG="$PROJECT_DIR/db/pg.log"
PORT="${PG_PORT:-5433}"
SOCK="/tmp/pgsock"
SUPERUSER="crm"
SUPERPASS="crmdev"

# Bundled libraries (ICU, OpenSSL 1.1) ship alongside the binaries
export LD_LIBRARY_PATH="$PROJECT_DIR/db/pgbin/lib${LD_LIBRARY_PATH:+:$LD_LIBRARY_PATH}"

mkdir -p "$SOCK"

# 0. Ensure binaries exist (copied from node_modules on first run)
bash "$PROJECT_DIR/scripts/pg-install.sh"

# 1. First run: initialize cluster
if [ ! -f "$DATA/PG_VERSION" ]; then
  echo "[pg] initdb -> $DATA"
  rm -rf "$DATA"
  printf '%s' "$SUPERPASS" > "$SOCK/pgpw"
  "$BIN/initdb" -D "$DATA" -U "$SUPERUSER" --pwfile="$SOCK/pgpw" -E UTF8 -A scram-sha-256 >/dev/null
  rm -f "$SOCK/pgpw"
fi

# 2. Remove stale pid if postgres is not actually running (sandbox restarts)
if [ -f "$DATA/postmaster.pid" ]; then
  if ! "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
    echo "[pg] removing stale postmaster.pid"
    rm -f "$DATA/postmaster.pid"
  fi
fi

# 2b. Recreate runtime directories that are missing after archives/snapshots
#     (empty directories are often dropped when a project is packed or restored)
for D in pg_notify pg_replslot pg_tblspc pg_twophase pg_commit_ts \
         pg_snapshots pg_stat pg_stat_tmp \
         pg_logical/snapshots pg_logical/mappings \
         pg_wal/archive_status pg_multixact/members pg_multixact/offsets; do
  [ -d "$DATA/$D" ] || mkdir -p "$DATA/$D"
done

# 3. Start if not running
if ! "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1; then
  echo "[pg] starting on 127.0.0.1:$PORT"
  "$BIN/pg_ctl" -D "$DATA" -l "$LOG" -w -t 60 \
    -o "-p $PORT -k $SOCK -c listen_addresses=127.0.0.1" start >/dev/null
fi

# 4. Wait for readiness and ensure the database exists
for i in $(seq 1 60); do
  if bun -e "
const { Client } = require('pg');
(async () => {
  const c = new Client({ connectionString: 'postgresql://$SUPERUSER:$SUPERPASS@127.0.0.1:$PORT/postgres' });
  await c.connect();
  const r = await c.query(\"SELECT 1 FROM pg_database WHERE datname = 'crm'\");
  if (r.rowCount === 0) { await c.query('CREATE DATABASE crm'); console.log('[pg] database crm created'); }
  await c.end();
})().catch(e => { console.error('[pg-wait]', e.message); process.exit(1); });
" 2>/dev/null; then
    echo "[pg] ready on 127.0.0.1:$PORT"
    exit 0
  fi
  sleep 0.5
done

echo "[pg] failed to become ready, see $LOG" >&2
exit 1

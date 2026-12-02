#!/usr/bin/env bash
# Копирует бинарники PostgreSQL 17 из npm-пакета @embedded-postgres/linux-x64
# в db/pgbin. Выполняется автоматически из scripts/pg-up.sh, если бинарников нет.
# Позволяет вести разработку на настоящем PostgreSQL без root и без Docker.
set -euo pipefail

PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
DEST="$PROJECT_DIR/db/pgbin"

if [ -x "$DEST/bin/postgres" ]; then
  echo "[pg-install] binaries already present: $DEST"
  exit 0
fi

SRC=""
for CAND in \
  "$PROJECT_DIR/node_modules/@embedded-postgres/linux-x64/native" \
  "$PROJECT_DIR/node_modules/@embedded-postgres/linux-x64"; do
  if [ -x "$CAND/bin/postgres" ]; then SRC="$CAND"; break; fi
done

if [ -z "$SRC" ]; then
  echo "[pg-install] ERROR: @embedded-postgres/linux-x64 not found in node_modules." >&2
  echo "            Run first:  npm install   (or: bun install)" >&2
  exit 1
fi

echo "[pg-install] copying PostgreSQL binaries -> $DEST"
mkdir -p "$DEST"
for ITEM in bin lib share; do
  if [ -d "$SRC/$ITEM" ]; then
    rm -rf "$DEST/$ITEM"
    cp -r "$SRC/$ITEM" "$DEST/$ITEM"
  fi
done
# initdb из пакета — динамический бинарник, ему нужны права на исполнение
chmod +x "$DEST/bin/"* 2>/dev/null || true
echo "[pg-install] done."

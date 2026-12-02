#!/usr/bin/env bash
# Восстановление CRM из резервной копии (ТЗ §21).
# Использование: bash deploy/scripts/restore.sh /путь/к/deploy/backups 20260101_030000
#   первый аргумент — каталог с бэкапами, второй — штамп (без префикса backup_).
# Последовательность: остановка app → восстановление БД (pg_restore) → uploads → старт → проверка.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

BACKUP_DIR="${1:-}"
STAMP="${2:-}"
fail() { echo "ОШИБКА: $*" >&2; exit 1; }

[ -n "$BACKUP_DIR" ] || fail "укажите каталог бэкапов: restore.sh deploy/backups 20260101_030000"
[ -n "$STAMP" ] || fail "укажите штамп: restore.sh deploy/backups 20260101_030000"
DB_DUMP="$BACKUP_DIR/db_$STAMP.dump"
UPLOADS_TAR="$BACKUP_DIR/uploads_$STAMP.tar.gz"
[ -f "$DB_DUMP" ] || fail "не найден дамп: $DB_DUMP"

bold() { echo -e "\e[1m$*\e[0m"; }
cd "$DEPLOY_DIR"
set -a; source .env 2>/dev/null; set +a

bold "== 1. Остановка приложения (БД продолжает работать) =="
docker compose stop app

bold "== 2. Восстановление БД =="
# Чистая схема: каскадное удаление и пересоздание публичной схемы
docker compose exec -T db psql -U crm -d crm -c "DROP SCHEMA public CASCADE; CREATE SCHEMA public;"
docker compose exec -T db pg_restore -U crm -d crm --no-owner --role=crm "/backups/db_$STAMP.dump"

bold "== 3. Восстановление uploads =="
if [ -f "$UPLOADS_TAR" ]; then
  # app остановлен: распаковываем через одноразовый контейнер с volume uploads
  docker compose run --rm --no-deps -v "$UPLOADS_TAR:/tmp/uploads.tar.gz:ro" app \
    sh -c "tar xzf /tmp/uploads.tar.gz -C /app"
  echo "[restore] uploads восстановлен"
else
  echo "[restore] uploads отсутствует в бэкапе — пропускаю"
fi

bold "== 4. Запуск приложения и миграции =="
docker compose up -d app
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1/api/health >/dev/null 2>&1; then
    echo "Восстановление завершено: приложение отвечает."
    exit 0
  fi
  sleep 2
  [ "$i" -eq 30 ] && fail "приложение не отвечает: docker compose logs app"
done

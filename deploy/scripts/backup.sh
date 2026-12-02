#!/usr/bin/env bash
# Резервное копирование CRM (ТЗ §21): pg_dump (custom-format) + uploads.
# Использование: bash deploy/scripts/backup.sh
# Расписание (cron, ежедневно в 3:00): 0 3 * * * bash /путь/к/deploy/scripts/backup.sh
# Retention: 14 дней (старые архивы удаляются).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
BACKUP_DIR="$DEPLOY_DIR/backups"
RETENTION_DAYS=14

mkdir -p "$BACKUP_DIR"
STAMP="$(date +%Y%m%d_%H%M%S)"
ARCHIVE="$BACKUP_DIR/backup_$STAMP.tar.gz"

cd "$DEPLOY_DIR"
set -a; source .env 2>/dev/null; set +a

# ─── 1. Дамп БД (custom-format → restore с --jobs) ───
echo "[backup] дамп PostgreSQL..."
docker compose exec -T db pg_dump -U crm -d crm -Fc -f "/backups/db_$STAMP.dump"

# ─── 2. Файлы uploads ───
echo "[backup] архивирую uploads..."
if docker compose exec -T app tar czf - -C /app uploads > "$BACKUP_DIR/uploads_$STAMP.tar.gz" 2>/dev/null; then
  echo "[backup] uploads включён в копию"
else
  rm -f "$BACKUP_DIR/uploads_$STAMP.tar.gz"
  echo "[backup] предупреждение: uploads не архивирован (контейнер недоступен?)"
fi

# ─── 3. Общий архив + метаданные ───
{
  echo "crm backup $STAMP"
  echo "db: db_$STAMP.dump (pg custom format)"
  echo "uploads: uploads_$STAMP.tar.gz"
  echo "restored with: deploy/scripts/restore.sh <этот архив-каталог>"
} > "$BACKUP_DIR/README_$STAMP.txt"

# Одиночные файлы остаются рядом: restore.sh принимает каталог
echo "[backup] готово:"
ls -lh "$BACKUP_DIR" | grep "$STAMP"

# ─── 4. Retention 14 дней ───
find "$BACKUP_DIR" -name "*.dump" -mtime +$RETENTION_DAYS -delete
find "$BACKUP_DIR" -name "*.tar.gz" -mtime +$RETENTION_DAYS -delete
find "$BACKUP_DIR" -name "README_*.txt" -mtime +$RETENTION_DAYS -delete
echo "[backup] файлы старше $RETENTION_DAYS дней удалены"

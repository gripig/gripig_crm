#!/usr/bin/env bash
# Обновление CRM без потери данных (ТЗ §21).
# Использование: bash deploy/scripts/update.sh
# Последовательность: новый код → пересборка → prisma migrate deploy → рестарт приложения.
# Данные (pg_data, uploads) живут в volumes и не затрагиваются.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_DIR="$(cd "$DEPLOY_DIR/.." && pwd)"

bold() { echo -e "\e[1m$*\e[0m"; }
fail() { echo "ОШИБКА: $*" >&2; exit 1; }

bold "== 1. Получение новой версии =="
cd "$REPO_DIR"
if [ -d .git ]; then
  git pull --ff-only || fail "git pull не удался — разрешите конфликты вручную"
else
  echo "Каталог не git-репозиторий — код уже обновлён вручную."
fi

bold "== 2. Резервная копия перед обновлением =="
bash "$SCRIPT_DIR/backup.sh" || fail "резервное копирование не удалось — обновление прервано"

bold "== 3. Сборка нового образа =="
cd "$DEPLOY_DIR"
docker compose build app

bold "== 4. Миграции (внутри нового образа, до переключения трафика) =="
set -a; source "$DEPLOY_DIR/.env"; set +a
docker compose run --rm --no-deps app sh -c "npx prisma migrate deploy"

bold "== 5. Рестарт приложения =="
docker compose up -d --no-deps app

bold "== 6. Проверка здоровья =="
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1/api/health >/dev/null 2>&1; then
    echo "Обновление завершено: приложение отвечает."
    exit 0
  fi
  sleep 2
  [ "$i" -eq 30 ] && {
    echo "ПРИЛОЖЕНИЕ НЕ ОТВЕЧАЕТ — откат на предыдущий образ:"
    docker compose up -d --no-deps --build app || true
    docker compose logs --tail 50 app
    fail "проверьте логи и восстановите БД при необходимости: deploy/scripts/restore.sh"
  }
done

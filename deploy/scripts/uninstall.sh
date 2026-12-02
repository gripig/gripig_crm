#!/usr/bin/env bash
# Удаление CRM с сервера (ТЗ §21 — обратная операция к install.sh).
#
# Использование:
#   sudo bash deploy/scripts/uninstall.sh            # удалить CRM: контейнеры, тома с данными, deploy/.env
#   sudo bash deploy/scripts/uninstall.sh --images   # то же + удалить собранные/загруженные образы
#   sudo bash deploy/scripts/uninstall.sh --full     # то же + полностью удалить Docker с сервера
#
# ВНИМАНИЕ: удаляется база данных PostgreSQL со всеми данными CRM.
# Если нужны резервные копии — они в deploy/backups/ (этот каталог скрипт не трогает).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

REMOVE_IMAGES=0
REMOVE_DOCKER=0
case "${1:-}" in
  --images) REMOVE_IMAGES=1 ;;
  --full)   REMOVE_IMAGES=1; REMOVE_DOCKER=1 ;;
  "")       ;;
  *) echo "Неизвестный аргумент: $1. Доступны: (без аргументов), --images, --full" >&2; exit 1 ;;
esac

[ "$(id -u)" -eq 0 ] || { echo "Запустите через sudo" >&2; exit 1; }

echo "Этот скрипт удалит: контейнеры CRM, тома с базой данных и загруженными файлами,"
echo "deploy/.env и маркер .superadmin-created. Данные CRM будут потеряны безвозвратно."
echo "Резервные копии в deploy/backups/ останутся на месте."
read -rp "Введите УДАЛИТЬ для подтверждения: " CONFIRM
[ "$CONFIRM" = "УДАЛИТЬ" ] || { echo "Отменено."; exit 1; }

cd "$DEPLOY_DIR"

# 1. Контейнеры, сети, именованные тома (crm_pg_data, crm_uploads)
if docker compose ps >/dev/null 2>&1; then
  docker compose --profile tools down -v --remove-orphans || true
fi
# На случай, если compose-проект уже не читается — удаляем тома напрямую
docker volume rm crm_pg_data crm_uploads 2>/dev/null || true

# 2. Файлы установки
rm -f "$DEPLOY_DIR/.env" "$DEPLOY_DIR/.superadmin-created"
rm -rf "$DEPLOY_DIR/certs"
echo "Файлы deploy/.env, .superadmin-created, deploy/certs удалены."

# 3. Образы (по запросу)
if [ "$REMOVE_IMAGES" -eq 1 ]; then
  docker rmi crm-app crm-cli 2>/dev/null || true
  docker image prune -f >/dev/null
  if [ "$REMOVE_DOCKER" -eq 1 ]; then
    apt-get purge -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null || true
    apt-get autoremove -y -qq >/dev/null || true
    rm -rf /var/lib/docker /var/lib/containerd
    echo "Docker полностью удалён с сервера."
  else
    echo "Образы CRM удалены (сам Docker остался)."
  fi
fi

echo
echo "Готово. Чтобы начать установку заново:"
echo "  sudo bash deploy/scripts/install.sh"
echo "Установщик заново создаст deploy/.env с новыми секретами и спросит email/пароль суперадминистратора."

#!/usr/bin/env bash
# Установка CRM на чистом VPS Ubuntu 24.04 (ТЗ §21).
# Использование: sudo bash deploy/scripts/install.sh
# Что делает: Docker + Compose → .env со секретами → сборка и запуск → суперадмин → health-check → HTTPS-инструкция.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
DEPLOY_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

bold() { echo -e "\e[1m$*\e[0m"; }
fail() { echo "ОШИБКА: $*" >&2; exit 1; }

[ "$(id -u)" -eq 0 ] || fail "запустите через sudo"

bold "== 1. Docker и Compose =="
if ! command -v docker >/dev/null 2>&1; then
  apt-get update -qq
  apt-get install -y -qq ca-certificates curl gnupg >/dev/null
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
  chmod a+r /etc/apt/keyrings/docker.asc
  echo "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu $(. /etc/os-release && echo "$VERSION_CODENAME") stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update -qq
  apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null
  systemctl enable --now docker
fi
docker compose version >/dev/null 2>&1 || fail "docker compose plugin не найден"

bold "== 2. Файл окружения =="
if [ ! -f "$DEPLOY_DIR/.env" ]; then
  cp "$DEPLOY_DIR/.env.example" "$DEPLOY_DIR/.env"
  # Автогенерация сильных секретов вместо заглушек
  sed -i "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$(openssl rand -hex 24)|" "$DEPLOY_DIR/.env"
  sed -i "s|^SESSION_SECRET=.*|SESSION_SECRET=$(openssl rand -hex 32)|" "$DEPLOY_DIR/.env"
  chmod 600 "$DEPLOY_DIR/.env"
  echo "Создан deploy/.env со сгенерированными секретами. Суперадмин — на шаге 4."
else
  echo "deploy/.env уже существует — не изменяю."
fi
set -a; source "$DEPLOY_DIR/.env"; set +a

bold "== 3. Сборка и запуск =="
cd "$DEPLOY_DIR"
# Временный самоподписанный сертификат, чтобы nginx поднялся сразу;
# после выпуска Let's Encrypt (шаг 6) заменяется настоящими файлами.
if [ ! -f "$DEPLOY_DIR/certs/fullchain.pem" ]; then
  command -v openssl >/dev/null 2>&1 || apt-get install -y -qq openssl >/dev/null
  install -d -m 700 "$DEPLOY_DIR/certs"
  openssl req -x509 -nodes -newkey rsa:2048 -days 365 \
    -keyout "$DEPLOY_DIR/certs/privkey.pem" -out "$DEPLOY_DIR/certs/fullchain.pem" \
    -subj "/CN=crm.local" >/dev/null 2>&1
  echo "Создан временный самоподписанный сертификат (deploy/certs) — будет заменён на Let's Encrypt (шаг 6)."
fi
docker compose up -d --build

bold "== 4. Первый суперадминистратор (CLI; публичной регистрации в системе нет) =="
if [ ! -f "$DEPLOY_DIR/.superadmin-created" ]; then
  if [ -z "${SUPERADMIN_EMAIL:-}" ]; then
    read -rp "Email суперадминистратора: " SA_EMAIL
    read -rsp "Пароль (минимум 8 символов): " SA_PASSWORD; echo
    [ "${#SA_PASSWORD}" -ge 8 ] || fail "пароль слишком короткий"
  else
    SA_EMAIL="$SUPERADMIN_EMAIL"
    SA_PASSWORD="${SUPERADMIN_PASSWORD:-}"
  fi
  if [ -z "$SA_PASSWORD" ]; then
    docker compose run --rm cli scripts/create-superadmin.ts --email "$SA_EMAIL"
  else
    docker compose run --rm cli scripts/create-superadmin.ts --email "$SA_EMAIL" --password "$SA_PASSWORD"
  fi
  touch "$DEPLOY_DIR/.superadmin-created"
  echo "Суперадмин создан. Пометка .superadmin-created защищает от повторного запуска."
else
  echo "Суперадмин уже создавался (.superadmin-created существует) — пропускаю."
fi

bold "== 5. Проверка здоровья =="
for i in $(seq 1 30); do
  if curl -fsS http://127.0.0.1/api/health >/dev/null 2>&1; then
    echo "Приложение работает: http://127.0.0.1/api/health"
    break
  fi
  sleep 2
  [ "$i" -eq 30 ] && fail "приложение не отвечает, см.: docker compose logs app"
done

bold "== 6. HTTPS (Let's Encrypt) =="
cat <<'EOF'

Следующие шаги (подробнее — docs/DEPLOYMENT.md):
  Сейчас сайт работает по HTTPS с временным самоподписанным сертификатом
  (браузер покажет предупреждение — это ожидаемо до шага 4 ниже).
  1. Пропишите DNS A-запись домена на IP этого сервера.
  2. sudo apt install certbot
  3. sudo certbot certonly --webroot -w deploy/certbot-www -d ваш-домен.ru --email ваш-email --agree-tos
  4. mkdir -p deploy/certs && cp /etc/letsencrypt/live/ваш-домен.ru/{fullchain,privkey}.pem deploy/certs/
  5. В deploy/nginx.conf замените «server_name _» на ваш-домен.ru
  6. sudo docker compose restart nginx
  Продление: certbot обновляет автоматически (systemd timer); либо cron:
    0 3 * * 1 certbot renew --webroot -w deploy/certbot-www && cd /путь/к/репозиторию/deploy && docker compose restart nginx
EOF
echo "Установка завершена."

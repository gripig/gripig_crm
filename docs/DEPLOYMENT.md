# Инструкции: установка, обновление, резервное копирование, восстановление

## 1. Установка на VPS Ubuntu 24.04 (ТЗ §21)

**Требования:** Ubuntu 24.04, 2 ГБ RAM (рекомендуется 4 ГБ), 20 ГБ диска, домен с A-записью на IP сервера, открытые порты 80/443.

```bash
# 1. Скопируйте репозиторий на сервер
git clone <репозиторий> crm && cd crm

# 2. Запустите установщик (Docker, .env со секретами, сборка, запуск)
sudo bash deploy/scripts/install.sh
```

Установщик: ставит Docker + Compose, создаёт `deploy/.env` со **сгенерированными** секретами
(`POSTGRES_PASSWORD`, `SESSION_SECRET`), собирает образ и поднимает три сервиса
(`app`, `db` — postgres:16-alpine, `nginx`), затем запрашивает email/пароль первого
суперадминистратора и создаёт его через CLI (публичной регистрации в системе нет).
По завершении проверяет `GET /api/health` (приложение + доступ к БД).

Миграции применяются автоматически при старте контейнера (`prisma migrate deploy`);
seed идемпотентен (организация, роли «Менеджер/Руководитель/Наблюдатель», 8 статусов
лидов, воронка, 6 типов дел, источники, причины отказа) — повторный запуск не создаёт дубликатов.

**HTTPS (Let's Encrypt):** пошаговая инструкция выводится установщиком (шаг 6) и повторена здесь:

```bash
sudo apt install certbot
sudo certbot certonly --webroot -w deploy/certbot-www -d ваш-домен.ru --email ваш@email --agree-tos
mkdir -p deploy/certs
cp /etc/letsencrypt/live/ваш-домен.ru/fullchain.pem deploy/certs/
cp /etc/letsencrypt/live/ваш-домен.ru/privkey.pem  deploy/certs/
# в deploy/nginx.conf: server_name ваш-домен.ru;
sudo docker compose -f deploy/docker-compose.yml restart nginx
```

Продление: certbot ставит systemd-таймер; пример cron для копирования свежих сертификатов —
в выводе install.sh. До получения сертификата nginx стартует с временным самоподписанным
сертификатом — установщик создаёт его автоматически в `deploy/certs/` (браузер покажет
предупреждение до замены на Let's Encrypt; для внутренней сети можно оставить его).

**Ручная проверка:**

```bash
curl -s http://127.0.0.1/api/health        # {"status":"ok","db":"up"}
docker compose -f deploy/docker-compose.yml ps
```

## 2. Обновление (без потери данных)

```bash
bash deploy/scripts/update.sh
```

Последовательность скрипта: `git pull` → **автоматический бэкап перед обновлением** →
пересборка образа → `prisma migrate deploy` (внутри нового образа, до переключения трафика)
→ рестарт только сервиса `app` → health-check. Данные (`pg_data`, `uploads`) — в volumes,
не затрагиваются. При неуспешном health-check скрипт выводит логи и подсказку по откату
через `restore.sh`.

## 3. Резервное копирование

```bash
bash deploy/scripts/backup.sh
```

Создаёт в `deploy/backups/`: `db_<штамп>.dump` (pg_dump, custom-format — восстановление
с `pg_restore --jobs`) + `uploads_<штамп>.tar.gz` + `README_<штамп>.txt`.
Retention: 14 дней (старые копии удаляются).

**Расписание (cron, ежедневно в 03:00):**

```cron
0 3 * * * bash /путь/к/репозиторию/deploy/scripts/backup.sh >> /var/log/crm-backup.log 2>&1
```

Рекомендуется также копировать `deploy/backups/` на отдельный носитель (rsync/S3).

## 4. Восстановление

```bash
bash deploy/scripts/restore.sh deploy/backups 20261201_030000
```

Скрипт останавливает `app` (БД продолжает работать), пересоздаёт схему
(`DROP SCHEMA public CASCADE; CREATE SCHEMA public;`), разворачивает дамп
(`pg_restore --no-owner`), восстанавливает `uploads`, запускает приложение
и проверяет `api/health`.

**Проверка восстановления на стенде (обязательная практика):** раз в квартал прогоняйте
`restore.sh` на копии БД и входите в систему — проверка целостности копий.

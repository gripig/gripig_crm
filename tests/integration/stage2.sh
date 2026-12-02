#!/usr/bin/env bash
# Приёмочные проверки Этапа 2 (сценарии 1-4 из §22 ТЗ + безопасность §19).
# Идемпотентны относительно БД: уникальные данные на каждый прогон.
set -uo pipefail
BASE=http://localhost:3000/api/v1
DIR=$(mktemp -d)
TS=$(date +%s)
EMAIL="manager$TS@crm.local"
DEPT_NAME="Отдел продаж $TS"
PASSED=0; FAILED=0

check() {
  if [ "$2" = "$3" ]; then PASSED=$((PASSED+1)); echo "PASS: $1 (=$3)"
  else FAILED=$((FAILED+1)); echo "FAIL: $1 — ожидалось $2, получено $3"; fi
}
jget() { python3 -c "import sys,json;d=json.load(sys.stdin);print(eval(sys.argv[1]))" "$1" 2>/dev/null; }
csrf() { grep crm_csrf "$1" | awk '{print $7}'; }

# ─── 0. Неавторизованный доступ ───
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST $BASE/users -H 'Content-Type: application/json' -d '{}')
check "неавторизованная мутация -> 401" 401 "$code"
code=$(curl -s -o /dev/null -w "%{http_code}" $BASE/users)
check "неавторизованное чтение -> 401" 401 "$code"

# ─── 1. Вход суперадмина ───
code=$(curl -s -o /dev/null -w "%{http_code}" -c $DIR/admin.txt -X POST $BASE/auth/login \
  -H 'Content-Type: application/json' -d '{"email":"admin@crm.local","password":"CRM-admin-2026!"}')
check "вход суперадмина" 200 "$code"
ADMIN_CSRF=$(csrf $DIR/admin.txt)
me=$(curl -s -b $DIR/admin.txt $BASE/auth/me)
super=$(echo "$me" | jget "d['user']['isSuperAdmin']")
check "профиль: суперадмин" "True" "$super"
grants_key=$(echo "$me" | jget "list(d['grants'].keys())[0]")
check "гранты суперадмина (__superadmin)" "__superadmin" "$grants_key"

# ─── 2. CSRF: мутация без токена ───
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/admin.txt -X POST $BASE/departments \
  -H 'Content-Type: application/json' -d '{"name":"Тест CSRF"}')
check "мутация без CSRF-токена -> 403" 403 "$code"

# ─── 3. Отдел ───
dept=$(curl -s -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X POST $BASE/departments \
  -H 'Content-Type: application/json' -d "{\"name\":\"$DEPT_NAME\"}")
DEPT_ID=$(echo "$dept" | jget "d['id']")
if [ -n "$DEPT_ID" ]; then check "отдел создан" ok ok; else check "отдел создан" ok пусто; fi

# ─── 4. Роли ───
roles=$(curl -s -b $DIR/admin.txt $BASE/roles)
MANAGER_ID=$(echo "$roles" | jget "[r['id'] for r in d if r['name']=='Менеджер'][0]")
if [ -n "$MANAGER_ID" ]; then check "seed-роли на месте" ok ok; else check "seed-роли на месте" ok пусто; fi
role_perm=$(curl -s -b $DIR/admin.txt $BASE/roles/$MANAGER_ID)
scope=$(echo "$role_perm" | jget "[p['scope'] for p in d['permissions'] if p['module']=='contacts' and p['action']=='view'][0]")
check "роль Менеджер: contacts.view = OWN" "OWN" "$scope"

# ─── 5. Сценарий 1 §22: создание пользователя ───
user=$(curl -s -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X POST $BASE/users \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"firstName\":\"Мария\",\"lastName\":\"Менеджерова\",\"departmentId\":\"$DEPT_ID\",\"roleIds\":[\"$MANAGER_ID\"],\"password\":\"Test-1234!\"}")
USER_ID=$(echo "$user" | jget "d['user']['id']")
if [ -n "$USER_ID" ]; then check "пользователь создан" ok ok; else check "пользователь создан" ok пусто; fi
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X POST $BASE/users \
  -H 'Content-Type: application/json' \
  -d "{\"email\":\"$EMAIL\",\"firstName\":\"Дубль\"}")
check "дубликат email -> 409" 409 "$code"

# ─── 6. Сценарий 2 §22: назначение роли (гранты пользователя) ───
login_code=$(curl -s -o /dev/null -w "%{http_code}" -c $DIR/mgr.txt -X POST $BASE/auth/login \
  -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"Test-1234!\"}")
check "вход менеджера" 200 "$login_code"
grants=$(curl -s -b $DIR/mgr.txt $BASE/auth/me | jget "d['grants']['contacts:view']")
check "менеджер видит contacts:view" "OWN" "$grants"
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/mgr.txt $BASE/users)
check "менеджеру запрещён раздел пользователей -> 403" 403 "$code"
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/mgr.txt $BASE/settings/organization)
check "менеджеру запрещены настройки -> 403" 403 "$code"

# ─── 7. Сценарий 3 §22: изменение прав действует мгновенно ───
original=$(curl -s -b $DIR/admin.txt $BASE/roles/$MANAGER_ID | python3 -c "
import sys, json
d = json.load(sys.stdin)
print(json.dumps({'rows': d['permissions']}))")
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X PUT $BASE/roles/$MANAGER_ID/permissions \
  -H 'Content-Type: application/json' \
  -d "$(echo "$original" | python3 -c "
import sys, json
rows = [r for r in json.load(sys.stdin)['rows'] if not (r['module'] == 'users' and r['action'] == 'view')]
rows.append({'module': 'users', 'action': 'view', 'allowed': True, 'scope': 'DEPARTMENT'})
print(json.dumps({'rows': rows}))")")
check "матрица прав обновлена" 200 "$code"
scope=$(curl -s -b $DIR/mgr.txt $BASE/auth/me | jget "d['grants'].get('users:view')")
check "новое право применилось сразу (кэш инвалидирован)" "DEPARTMENT" "$scope"
curl -s -o /dev/null -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X PUT $BASE/roles/$MANAGER_ID/permissions \
  -H 'Content-Type: application/json' -d "$original"
grants=$(curl -s -b $DIR/mgr.txt $BASE/auth/me | jget "d['grants'].get('users:view', 'нет')")
check "право отозвано мгновенно" "нет" "$grants"

# ─── 8. Сценарий 4 §22: индивидуальные разрешения (запрет сильнее роли) ───
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X PUT $BASE/users/$USER_ID/permissions \
  -H 'Content-Type: application/json' -d '{"overrides":[{"module":"contacts","action":"view","state":"DENY"}]}')
check "индивидуальный запрет сохранён" 200 "$code"
grants=$(curl -s -b $DIR/mgr.txt $BASE/auth/me | jget "d['grants'].get('contacts:view', 'нет')")
check "явный DENY перекрыл роль" "нет" "$grants"
curl -s -o /dev/null -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X PUT $BASE/users/$USER_ID/permissions \
  -H 'Content-Type: application/json' -d '{"overrides":[]}'
grants=$(curl -s -b $DIR/mgr.txt $BASE/auth/me | jget "d['grants'].get('contacts:view', 'нет')")
check "после снятия запрета роль вернулась" "OWN" "$grants"

# ─── 9. Блокировка пользователя (§13.1) ───
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X POST $BASE/users/$USER_ID/block)
check "блокировка менеджера" 200 "$code"
blocked=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/mgr.txt $BASE/auth/me)
check "заблокированный теряет сессию -> 401" 401 "$blocked"
login=$(curl -s -X POST $BASE/auth/login -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"Test-1234!\"}")
msg=$(echo "$login" | jget "d['error']['message']")
check "вход заблокированного отклонён" "Учётная запись заблокирована. Обратитесь к администратору" "$msg"
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X POST $BASE/users/$USER_ID/unblock)
check "разблокировка" 200 "$code"
ADMIN_ID=$(curl -s -b $DIR/admin.txt $BASE/auth/me | jget "d['user']['id']")
self=$(curl -s -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X POST $BASE/users/$ADMIN_ID/block -w "%{http_code}" -o /dev/null)
check "нельзя заблокировать себя -> 409" 409 "$self"

# ─── 10. Сброс пароля ───
reset=$(curl -s -b $DIR/admin.txt -H "X-CSRF-Token: $ADMIN_CSRF" -X POST $BASE/users/$USER_ID/reset-password)
NEWPWD=$(echo "$reset" | jget "d['newPassword']")
if [ ${#NEWPWD} -ge 8 ]; then check "сброс вернул временный пароль" ok ok; else check "сброс вернул временный пароль" ok пусто; fi
must_flag=$(curl -s -X POST $BASE/auth/login -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$NEWPWD\"}" | jget "d['mustChangePassword']")
check "после сброса требуется смена пароля" "True" "$must_flag"

# ─── 11. Смена пароля ───
code=$(curl -s -o /dev/null -w "%{http_code}" -c $DIR/mgr2.txt -X POST $BASE/auth/login \
  -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"$NEWPWD\"}")
check "вход с временным паролем" 200 "$code"
MGR2_CSRF=$(csrf $DIR/mgr2.txt)
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/mgr2.txt -X POST $BASE/auth/change-password \
  -H "X-CSRF-Token: $MGR2_CSRF" -H 'Content-Type: application/json' \
  -d "{\"current\":\"$NEWPWD\",\"next\":\"MyNew-2026!\"}")
check "смена пароля после сброса" 200 "$code"
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST $BASE/auth/login -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL\",\"password\":\"MyNew-2026!\"}")
check "вход с новым паролем" 200 "$code"

# ─── 12. Аудит-журнал ───
audit=$(curl -s -b $DIR/admin.txt "$BASE/audit?pageSize=100")
found=$(echo "$audit" | python3 -c "
import sys, json
d = json.load(sys.stdin)
print(any(i['action'] in ('user_created','permission_changed','user_blocked') for i in d['items']))")
check "журнал аудита фиксирует изменения прав" "True" "$found"
code=$(curl -s -o /dev/null -w "%{http_code}" -b $DIR/mgr2.txt $BASE/audit)
check "журнал недоступен без settings.manage -> 403" 403 "$code"

# ─── 13. Ограничение попыток входа (§19) ───
for i in 1 2 3 4 5; do
  curl -s -o /dev/null -X POST $BASE/auth/login -H 'Content-Type: application/json' \
    -d "{\"email\":\"intruder$TS@crm.local\",\"password\":\"wrong\"}"
done
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST $BASE/auth/login -H 'Content-Type: application/json' \
  -d "{\"email\":\"intruder$TS@crm.local\",\"password\":\"wrong\"}")
check "после 5 неудач -> 429" 429 "$code"

# ─── 14. Сессии ───
sessions=$(curl -s -b $DIR/admin.txt $BASE/users/$USER_ID/sessions | python3 -c "import sys,json; print(len(json.load(sys.stdin)))")
[ "$sessions" -ge 0 ] && PASSED=$((PASSED+1)) && echo "PASS: список сессий доступен"

echo ""
echo "======================================"
echo "ИТОГО: $PASSED прошло, $FAILED упало"
exit $FAILED

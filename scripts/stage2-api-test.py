#!/usr/bin/env python3
"""Тесты этапа 2 (восстановлен): аутентификация, сессии, права, блокировки (§22 сценарии 1-4)."""
import json
import random
import subprocess

BASE = "http://127.0.0.1:3000/api/v1"
SUF = str(random.randint(100000, 999999))
subprocess.run("rm -f /tmp/jar-s2-*.txt /tmp/jar-obs7*.txt 2>/dev/null", shell=True)

results = []
def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("OK  " if cond else "FAIL") + " | " + name + (f" | {str(detail)[:200]}" if detail and not cond else ""))

def csrf(jar):
    return subprocess.check_output(f"grep crm_csrf {jar} | awk '{{print $7}}'", shell=True, text=True).strip()

def api(jar, method, path, body=None, headers=None):
    cmd = f'''curl -s -b {jar} -c {jar} -X {method} "{BASE}{path}" -H "Content-Type: application/json" -H "X-CSRF-Token: {csrf(jar)}"'''
    for k, v in (headers or {}).items():
        cmd += f' -H "{k}: {v}"'
    if body is not None:
        cmd += f" -d '{json.dumps(body, ensure_ascii=False)}'"
    return json.loads(subprocess.check_output(cmd, shell=True, text=True))

def login(jar, email, password):
    subprocess.run(f'curl -s -c {jar} "{BASE}/auth/me" > /dev/null', shell=True)
    return api(jar, "POST", "/auth/login", {"email": email, "password": password})

# ─── Аутентификация ───
jar = "/tmp/jar-s2-admin.txt"
me0 = api(jar, "GET", "/auth/me")
check("Без сессии /auth/me → 401", me0.get("error", {}).get("code") == "UNAUTHORIZED", me0)

bad = login("/tmp/jar-s2-x.txt", "admin@crm.local", "wrong-password-123")
check("Неверный пароль отклоняется", bad.get("error", {}).get("code") in ("UNAUTHORIZED", "VALIDATION_ERROR"), bad)

ok = login(jar, "admin@crm.local", "CRM-admin-2026!")
check("Вход суперадмином", "user" in ok, ok)
me = api(jar, "GET", "/auth/me")
check("Сессия выдаёт пользователя, организацию и права", "user" in me and "organization" in me and "grants" in me, list(me.keys()))
check("Таймзона организации — Asia/Yekaterinburg", me.get("organization", {}).get("timezone") == "Asia/Yekaterinburg", me.get("organization"))

# CSRF: мутация без токена
no_csrf = json.loads(subprocess.check_output(
    f'curl -s -b {jar} -X POST "{BASE}/auth/logout" -H "Content-Type: application/json" -d \'{{}}\'',
    shell=True, text=True))
check("Мутация без CSRF-токена отклоняется", no_csrf.get("error", {}).get("code") in ("FORBIDDEN", "VALIDATION_ERROR", "UNAUTHORIZED"), no_csrf)

# ─── Сценарий 1: создание пользователя ───
roles = api(jar, "GET", "/roles")
roles_list = roles if isinstance(roles, list) else roles.get("items", [])
manager_role = next((r for r in roles_list if r["name"] == "Менеджер"), None)
check("Seed-роль «Менеджер» существует", manager_role is not None, [r["name"] for r in roles_list])

# Восстановить seed-набор прав роли (предыдущие прогоны могли изменить матрицу)
biz = ["view", "create", "update", "import", "export", "bulk", "reassign"]
biz_modules = ["contacts", "companies", "leads", "deals", "activities"]
seed_rows = [{"module": m, "action": a, "allowed": True, "scope": "OWN"} for m in biz_modules for a in biz]
seed_rows += [
    {"module": "leads", "action": "delete", "allowed": True, "scope": "OWN"},
    {"module": "calendar", "action": "view", "allowed": True, "scope": "OWN"},
    {"module": "pipelines", "action": "view", "allowed": True, "scope": None},
]
if manager_role:
    api(jar, "PUT", f"/roles/{manager_role['id']}/permissions", {"rows": seed_rows})

email1 = f"mgr{SUF}@crm.local"
u1 = api(jar, "POST", "/users", {
    "email": email1, "firstName": "Максим", "lastName": "Менеджеров",
    "roleIds": [manager_role["id"]] if manager_role else [], "password": "Mgr-pass-2026!",
})
check("Создание пользователя", "user" in u1, u1)
u1_id = (u1.get("user") or u1).get("id")

dup = api(jar, "POST", "/users", {"email": email1, "firstName": "Дубль", "roleIds": []})
check("Дубликат email отклоняется", dup.get("error", {}).get("code") in ("CONFLICT", "VALIDATION_ERROR"), dup)

short_pwd = api(jar, "POST", "/users", {"email": f"short{SUF}@crm.local", "firstName": "X", "password": "abc"})
check("Короткий пароль отклоняется", short_pwd.get("error", {}).get("code") in ("VALIDATION_ERROR",), short_pwd)

# ─── Сценарий 2: назначение роли / вход нового пользователя ───
jar1 = "/tmp/jar-s2-user.txt"
u1_login = login(jar1, email1, "Mgr-pass-2026!")
check("Новый пользователь входит", "user" in u1_login, u1_login)
u1_me = api(jar1, "GET", "/auth/me")
check("Роль применена (права leads.view есть)", "leads:view" in u1_me.get("grants", {}), u1_me.get("grants"))
u1_lead = api(jar1, "POST", "/leads", {"title": f"Проверка прав {SUF}"})
check("Менеджер создаёт лид (по роли)", "lead" in u1_lead or "id" in u1_lead, u1_lead)

# ─── Сценарий 3: изменение прав действует без перезапуска ───
# Забираем у роли право view лидов (матрица без leads.view)
if manager_role:
    saved = api(jar, "PUT", f"/roles/{manager_role['id']}/permissions", {"rows": [
        {"module": "contacts", "action": "view", "scope": "ALL", "allowed": True},
        {"module": "companies", "action": "view", "scope": "ALL", "allowed": True},
    ]})
    check("Матрица роли обновлена", "error" not in saved, saved)
    u1_me2 = api(jar1, "GET", "/auth/me")
    check("Права изменились мгновенно (leads:view исчезло)", "leads:view" not in u1_me2.get("grants", {}), u1_me2.get("grants"))
    u1_lead2 = api(jar1, "POST", "/leads", {"title": f"Должно быть отказано {SUF}"})
    check("Мутация без права → 403", u1_lead2.get("error", {}).get("code") == "FORBIDDEN", u1_lead2)
    # возвращаем
    api(jar, "PUT", f"/roles/{manager_role['id']}/permissions", {"rows": [
        {"module": "leads", "action": "view", "scope": "ALL", "allowed": True},
        {"module": "leads", "action": "create", "scope": "OWN", "allowed": True},
        {"module": "leads", "action": "update", "scope": "OWN", "allowed": True},
        {"module": "contacts", "action": "view", "scope": "ALL", "allowed": True},
        {"module": "companies", "action": "view", "scope": "ALL", "allowed": True},
    ]})
    u1_me3 = api(jar1, "GET", "/auth/me")
    check("Право возвращено мгновенно", "leads:view" in u1_me3.get("grants", {}), u1_me3.get("grants"))

# Индивидуальный DENY перекрывает роль
deny = api(jar, "PUT", f"/users/{u1_id}/permissions", {"overrides": [
    {"module": "leads", "action": "view", "state": "DENY"},
]})
check("Индивидуальное право установлено", "error" not in deny, deny)
u1_me4 = api(jar1, "GET", "/auth/me")
check("DENY перекрывает роль", "leads:view" not in u1_me4.get("grants", {}), u1_me4.get("grants"))
api(jar, "PUT", f"/users/{u1_id}/permissions", {"overrides": []})

# ─── Сценарий 4: ограничение доступа ───
user_mgmt = api(jar1, "GET", "/users")
check("Менеджеру недоступен раздел пользователей", user_mgmt.get("error", {}).get("code") == "FORBIDDEN", user_mgmt)

# ─── Смена пароля и отзыв прочих сессий ───
login("/tmp/jar-s2-b.txt", email1, "Mgr-pass-2026!")  # вторая сессия того же пользователя
changed = api(jar1, "POST", "/auth/change-password", {"current": "Mgr-pass-2026!", "next": "Mgr-pass-2026!x"})
check("Смена пароля", changed.get("ok") is True or "error" not in changed, changed)
old_session = api("/tmp/jar-s2-b.txt", "GET", "/auth/me")
check("Другая сессия отозвана после смены пароля", old_session.get("error", {}).get("code") == "UNAUTHORIZED", old_session)
current_alive = api(jar1, "GET", "/auth/me")
check("Текущая сессия жива после смены пароля", "user" in current_alive, current_alive)
relogin = login("/tmp/jar-s2-y.txt", email1, "Mgr-pass-2026!x")
check("Вход с новым паролем", "user" in relogin, relogin)

# ─── Блокировка: мгновенный отзыв сессий ───
block = api(jar, "POST", f"/users/{u1_id}/block")
check("Блокировка пользователя", block.get("isActive") is False or "error" not in block, block)
blocked_me = login("/tmp/jar-s2-z.txt", email1, "Mgr-pass-2026!x")
check("Заблокированный не входит", blocked_me.get("error", {}).get("code") in ("UNAUTHORIZED", "FORBIDDEN", "VALIDATION_ERROR"), blocked_me)
unblock = api(jar, "POST", f"/users/{u1_id}/unblock")
check("Разблокировка", "error" not in unblock, unblock)

# ─── Защита последнего суперадмина ───
me_admin = api(jar, "GET", "/auth/me")
admin_id = me_admin["user"]["id"]
self_block = api(jar, "POST", f"/users/{admin_id}/block")
check("Нельзя заблокировать последнего суперадмина", self_block.get("error", {}).get("code") in ("CONFLICT", "BAD_REQUEST", "VALIDATION_ERROR", "FORBIDDEN") or self_block.get("isActive") is True, self_block)

# ─── Выход ───
jar_z = "/tmp/jar-s2-z2.txt"
login(jar_z, email1, "Mgr-pass-2026!x")
logout = api(jar_z, "POST", "/auth/logout")
check("Выход", logout.get("ok") is True or "error" not in logout, logout)
after_logout = api(jar_z, "GET", "/auth/me")
check("Сессия отозвана после выхода", after_logout.get("error", {}).get("code") == "UNAUTHORIZED", after_logout)

# Восстановление seed-набора прав роли «Менеджер» (проведённые тесты меняли матрицу)
if manager_role:
    api(jar, "PUT", f"/roles/{manager_role['id']}/permissions", {"rows": seed_rows})

print("\n==== Этап 2 API: " + str(sum(1 for _, ok in results if ok)) + "/" + str(len(results)) + " ====")

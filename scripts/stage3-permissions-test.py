#!/usr/bin/env python3
"""Проверка прав на бизнес-модулях: Наблюдатель (только просмотр) и scope OWN."""
import json
import random
import subprocess

BASE = "http://127.0.0.1:3000/api/v1"
SUF = str(random.randint(10000, 99999))

def csrf(jar):
    return subprocess.check_output(f"grep crm_csrf {jar} | awk '{{print $7}}'", shell=True, text=True).strip()

def login(jar, email, password):
    subprocess.run(f'curl -s -c {jar} "{BASE}/auth/me" > /dev/null', shell=True)
    out = subprocess.check_output(
        f'''curl -s -b {jar} -c {jar} -X POST "{BASE}/auth/login" -H "Content-Type: application/json" \
        -H "X-CSRF-Token: {csrf(jar)}" -d '{json.dumps({"email": email, "password": password})}' ''',
        shell=True, text=True)
    return json.loads(out)

def api(jar, method, path, body=None):
    cmd = f'''curl -s -b {jar} -X {method} "{BASE}{path}" -H "Content-Type: application/json" \
      -H "X-CSRF-Token: {csrf(jar)}"'''
    if body is not None:
        cmd += f" -d '{json.dumps(body, ensure_ascii=False)}'"
    return json.loads(subprocess.check_output(cmd, shell=True, text=True))

results = []
def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("OK  " if cond else "FAIL") + " | " + name + (f" | {str(detail)[:200]}" if detail and not cond else ""))

admin_jar = "/tmp/jar-admin.txt"
login(admin_jar, "admin@crm.local", "CRM-admin-2026!")

# Создаём пользователя с ролью «Наблюдатель» (только view всех записей)
roles = api(admin_jar, "GET", "/roles")
roles_list = roles if isinstance(roles, list) else roles.get("items", [])
observer_role = next((r for r in roles_list if r["name"] == "Наблюдатель"), None)
if not observer_role:
    print("FAIL | Роль «Наблюдатель» не найдена в seed"); raise SystemExit(1)

new_user = api(admin_jar, "POST", "/users", {
    "email": f"observer-{SUF}@crm.local",
    "firstName": "Нина", "lastName": "Наблюдатель",
    "roleIds": [observer_role["id"]],
    "password": "Observer-Test-2026!",
})
check("Создан пользователь с ролью Наблюдатель", "user" in new_user, new_user)
observer_id = new_user.get("user", {}).get("id")

obs_jar = "/tmp/jar-observer.txt"
login_result = login(obs_jar, f"observer-{SUF}@crm.local", "Observer-Test-2026!")
check("Наблюдатель вошёл", "user" in login_result, login_result)

# Создаём контакт от суперадмина
contact = api(admin_jar, "POST", "/contacts", {"firstName": "Право", "lastName": f"Тест-{SUF}", "phone": f"+7903{SUF}01"})
check("Суперадмин создал контакт", "id" in contact, contact)

# Наблюдатель: видит, но создать/изменить/удалить не может
lst = api(obs_jar, "GET", "/contacts?pageSize=5")
check("Наблюдатель видит список контактов (view ALL)", lst.get("total", 0) >= 1, lst)
denied_create = api(obs_jar, "POST", "/contacts", {"firstName": "Нет", "lastName": "Права"})
check("Наблюдателю запрещено создание (403)", denied_create.get("error", {}).get("code") == "FORBIDDEN", denied_create)
denied_update = api(obs_jar, "PATCH", f"/contacts/{contact['id']}", {"firstName": "Взлом"})
check("Наблюдателю запрещено редактирование (403)", denied_update.get("error", {}).get("code") == "FORBIDDEN", denied_update)
denied_delete = api(obs_jar, "DELETE", f"/contacts/{contact['id']}")
check("Наблюдателю запрещено удаление (403)", denied_delete.get("error", {}).get("code") == "FORBIDDEN", denied_delete)
denied_import = api(obs_jar, "POST", "/contacts/import/analyze")
check("Наблюдателю запрещён импорт (403)", denied_import.get("error", {}).get("code") == "FORBIDDEN", denied_import)

# Менеджер с scope OWN: видит только свои записи
manager_user = api(admin_jar, "POST", "/users", {
    "email": f"manager-{SUF}@crm.local",
    "firstName": "Максим", "lastName": "Менеджеров",
    "roleIds": [next(r["id"] for r in roles_list if r["name"] == "Менеджер")],
    "password": "Manager-Test-2026!",
})
check("Создан пользователь с ролью Менеджер", "user" in manager_user, manager_user)
mgr_jar = "/tmp/jar-manager.txt"
login(mgr_jar, f"manager-{SUF}@crm.local", "Manager-Test-2026!")

own_contact = api(mgr_jar, "POST", "/contacts", {"firstName": "Свой", "lastName": f"Контакт-{SUF}"})
check("Менеджер создал свой контакт", "id" in own_contact, own_contact)

foreign = api(mgr_jar, "PATCH", f"/contacts/{contact['id']}", {"firstName": "Чужой"})
check("Менеджеру запрещено чужой контакт (scope OWN)", foreign.get("error", {}).get("code") == "FORBIDDEN", foreign)
foreign_del = api(mgr_jar, "DELETE", f"/contacts/{contact['id']}")
check("Менеджеру запрещено удалять чужой контакт", foreign_del.get("error", {}).get("code") == "FORBIDDEN", foreign_del)

own_list = api(mgr_jar, "GET", "/contacts?pageSize=100")
foreign_visible = any(i["id"] == contact["id"] for i in own_list.get("items", []))
own_visible = any(i["id"] == own_contact["id"] for i in own_list.get("items", []))
check("В списке менеджера есть свой контакт", own_visible)
check("В списке менеджера НЕТ чужих контактов (scope OWN)", not foreign_visible)

# Смена ответственного: в seed «Менеджеру» выдан reassign (свои записи) — разрешено,
# у Наблюдателя нет ни update, ни reassign
reassign = api(mgr_jar, "PATCH", f"/contacts/{own_contact['id']}", {"responsibleId": observer_id})
check("Менеджер переназначил ответственного у своего контакта (право reassign из seed)", reassign.get("id") == own_contact["id"], reassign)
no_reassign = api(obs_jar, "PATCH", f"/contacts/{contact['id']}", {"responsibleId": observer_id})
check("Наблюдателю запрещено редактирование (нет update/reassign)", no_reassign.get("error", {}).get("code") == "FORBIDDEN", no_reassign)

# Изоляция истории карточки
hist = api(mgr_jar, "GET", f"/history?entityType=CONTACT&entityId={contact['id']}")
check("История чужого контакта скрыта от менеджера (scope)", hist.get("error", {}).get("code") == "FORBIDDEN", hist)

print("\n==== Права: " + str(sum(1 for _, ok in results if ok)) + "/" + str(len(results)) + " ====")

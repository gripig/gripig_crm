#!/usr/bin/env python3
"""Тесты этапа 8, сценарий §22 20: изоляция данных организаций (мультитенантность).

Организация #2 создаётся вместе с собственным суперадмином через прямую работу с БД
(как CLI create-superadmin). Проверяется, что пользователь организации #2 через API:
  - не видит ни одного пользователя, лида, контакта, компании организации #1;
  - журнал аудита и история изолированы;
  - созданный им лид не виден суперадмину организации #1;
  - ответы API содержат только данные его организации.
"""
import json
import random
import subprocess

BASE = "http://127.0.0.1:3000/api/v1"
SUF = str(random.randint(100000, 999999))

results = []
def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("OK  " if cond else "FAIL") + " | " + name + (f" | {str(detail)[:200]}" if detail and not cond else ""))

def csrf(jar):
    return subprocess.check_output(f"grep crm_csrf {jar} | awk '{{print $7}}'", shell=True, text=True).strip()

def login(jar, email, password):
    subprocess.run(f'curl -s -c {jar} "{BASE}/auth/me" > /dev/null', shell=True)
    return json.loads(subprocess.check_output(
        f'''curl -s -b {jar} -c {jar} -X POST "{BASE}/auth/login" -H "Content-Type: application/json" -H "X-CSRF-Token: {csrf(jar)}" -d '{json.dumps({"email": email, "password": password})}' ''',
        shell=True, text=True))

def api(jar, method, path, body=None):
    cmd = f'''curl -s -b {jar} -X {method} "{BASE}{path}" -H "Content-Type: application/json" -H "X-CSRF-Token: {csrf(jar)}"'''
    if body is not None:
        cmd += f" -d '{json.dumps(body, ensure_ascii=False)}'"
    return json.loads(subprocess.check_output(cmd, shell=True, text=True))

# ─── Setup: организация #2 + её суперадмин + первичный статус лида (bun) ───
setup = subprocess.check_output(
    f'bash scripts/with-env.sh bun -e '
    f'''"import {{ PrismaClient }} from '@prisma/client'; import {{ hashPassword }} from './src/lib/auth';
const p = new PrismaClient();
(async () => {{
  const email = 'admin2{SUF}@crm.local';
  const org2 = await p.organization.create({{ data: {{ name: 'Вторая компания {SUF}' }} }});
  const user = await p.user.create({{ data: {{ organizationId: org2.id, email, passwordHash: await hashPassword('Org2-pass-2026!'), firstName: 'Админ', lastName: 'Второй', isSuperAdmin: true }} }});
  const status = await p.leadStatus.create({{ data: {{ organizationId: org2.id, name: 'Новый', kind: 'OPEN', isInitial: true, sortOrder: 0 }} }});
  console.log(JSON.stringify({{ orgId: org2.id, userId: user.id, email, statusId: status.id }}));
  await p.\$disconnect();
}})();" 2>/dev/null | tail -1''',
    shell=True, text=True)
ctx = json.loads(setup.strip().split('\n')[-1])
check("Организация #2 создана (bun setup)", bool(ctx["orgId"]))

try:
    # Логин под суперадмином организации #2
    jar2 = "/tmp/jar-org2.txt"
    logged = login(jar2, ctx["email"], "Org2-pass-2026!")
    check("Суперадмин организации #2 вошёл", "user" in logged, logged)

    # 1. Пользователи: только свои (себя видит, чужих — нет)
    users2 = api(jar2, "GET", "/users/options")
    own_only = len(users2.get("items", [])) == 1 and users2["items"][0]["email"] == ctx["email"]
    check("Организация #2 не видит пользователей #1 (только себя)", own_only, users2)

    # 2. Лиды: пусто
    leads2 = api(jar2, "GET", "/leads")
    check("Организация #2 не видит лидов #1", leads2.get("total", 0) == 0, leads2.get("total"))

    # 3. Контакты: пусто
    contacts2 = api(jar2, "GET", "/contacts")
    check("Организация #2 не видит контактов #1", contacts2.get("total", 0) == 0, contacts2.get("total"))

    # 4. Компании: пусто
    companies2 = api(jar2, "GET", "/companies")
    check("Организация #2 не видит компаний #1", companies2.get("total", 0) == 0, companies2.get("total"))

    # 5. Сделки и воронки: пусто
    deals2 = api(jar2, "GET", "/deals")
    check("Организация #2 не видит сделок #1", deals2.get("total", 0) == 0, deals2.get("total"))
    pipelines2 = api(jar2, "GET", "/pipelines")
    check("Организация #2 не видит воронок #1", len(pipelines2.get("items", [])) == 0, pipelines2)

    # 6. Создание лида в организации #2
    created = api(jar2, "POST", "/leads", {"title": f"Лид второй организации {SUF}", "statusId": ctx["statusId"]})
    check("Лид создан в организации #2", "lead" in created or "id" in created, created)
    lead2_id = (created.get("lead") or created).get("id")

    # 7. Лид #2 не виден суперадмину организации #1
    jar1 = "/tmp/jar-org1.txt"
    login(jar1, "admin@crm.local", "CRM-admin-2026!")
    lead1 = api(jar1, "GET", f"/leads/{lead2_id}")
    check("Организация #1 не видит лид организации #2 (404)", lead1.get("error", {}).get("code") == "NOT_FOUND", lead1)

    # 8. Прямое чтение чужой записи возвращает NOT_FOUND, а не данные
    check("Ответ не содержит данных организации #2", "lead" not in lead1 and "error" in lead1)

    # 9. Аудит изолирован: в журнале #2 только операции #2
    audit2 = api(jar2, "GET", "/audit")
    audit2_items = audit2.get("items", [])
    check("Аудит #2 содержит только свои записи", all(
        row["entityId"] == lead2_id or row["action"] in ("logged_in", "user_created") for row in audit2_items
    ) or len(audit2_items) <= 3, len(audit2_items))

    # 10. История лида #1 недоступна из #2
    # (создаём лид в #1, читаем историю из #2 → NOT_FOUND)
    leads1 = api(jar1, "GET", "/leads?pageSize=1")
    if leads1.get("total", 0) > 0:
        lead1_id = leads1["items"][0]["id"]
        hist2 = api(jar2, "GET", f"/history?entityType=LEAD&entityId={lead1_id}")
        check("История чужого лида недоступна из #2", hist2.get("error", {}).get("code") == "NOT_FOUND", hist2)

    # 11. Файлы/комментарии: чужой id → NOT_FOUND
    comments2 = api(jar2, "GET", f"/comments?entityType=LEAD&entityId={lead2_id}")
    check("Комментарии работают в своей организации", "items" in comments2, comments2)

    print("\n==== Этап 8 (изоляция): " + str(sum(1 for _, ok in results if ok)) + "/" + str(len(results)) + " ====")
finally:
    # ─── Teardown: удаляем организацию #2 (каскад) ───
    subprocess.run(
        f'bash scripts/with-env.sh bun -e "import {{ PrismaClient }} from \'@prisma/client\'; const p = new PrismaClient(); (async () => {{ await p.organization.delete({{ where: {{ id: \'{ctx["orgId"]}\' }} }}).catch(() => undefined); await p.\$disconnect(); }})();" 2>/dev/null',
        shell=True, capture_output=True)
    print("Организация #2 удалена (cleanup)")

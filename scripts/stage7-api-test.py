#!/usr/bin/env python3
"""Тесты этапа 7: интеграции — API-ключи, публичный эндпоинт, распределение, идемпотентность, логи (§22 сценарий 18)."""
import hashlib
import json
import random
import subprocess

BASE = "http://127.0.0.1:3000/api/v1"
SUF = str(random.randint(100000, 999999))
CSRF = subprocess.check_output("grep crm_csrf /tmp/crm-cookies.txt | awk '{print $7}'", shell=True, text=True).strip()

def api(method, path, body=None, headers=None):
    cmd = f'''curl -s -b /tmp/crm-cookies.txt -X {method} "{BASE}{path}" -H "Content-Type: application/json" -H "X-CSRF-Token: {CSRF}"'''
    for k, v in (headers or {}).items():
        cmd += f' -H "{k}: {v}"'
    if body is not None:
        cmd += f" -d '{json.dumps(body, ensure_ascii=False)}'"
    out = subprocess.check_output(cmd, shell=True, text=True)
    try:
        return json.loads(out)
    except json.JSONDecodeError:
        return {"raw": out[:200]}

def public_post(payload, key=None, idem=None):
    cmd = f'''curl -s -X POST "{BASE}/integrations/leads" -H "Content-Type: application/json"'''
    if key:
        cmd += f' -H "Authorization: Bearer {key}"'
    if idem:
        cmd += f' -H "Idempotency-Key: {idem}"'
    cmd += f" -d '{json.dumps(payload, ensure_ascii=False)}'"
    out = subprocess.check_output(cmd, shell=True, text=True)
    try:
        return json.loads(out), 0
    except json.JSONDecodeError:
        return {"raw": out[:200]}, 0

results = []
def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("OK  " if cond else "FAIL") + " | " + name + (f" | {str(detail)[:250]}" if detail and not cond else ""))

PHONE_MAIN = f"+7 999 {SUF[:3]}-{SUF[3:]}"  # уникальный телефон

# ─── Права: чтение ключей без права settings:manage ───
roles = api("GET", "/roles")
roles_list = roles if isinstance(roles, list) else roles.get("items", [])
observer_role = next((r for r in roles_list if r["name"] == "Наблюдатель"), None)
obs_email = f"obs7{SUF}@crm.local"
obs = api("POST", "/users", {"email": obs_email, "firstName": "Наблюдатель", "lastName": "Этап7", "roleIds": [observer_role["id"]] if observer_role else [], "password": "Obs-pass-2026!"})
check("Создан пользователь-наблюдатель", "user" in obs, obs)
obs_jar = "/tmp/jar-obs7.txt"
subprocess.run(f'curl -s -c {obs_jar} "{BASE}/auth/me" > /dev/null', shell=True)
obs_csrf = subprocess.check_output(f"grep crm_csrf {obs_jar} | awk '{{print $7}}'", shell=True, text=True).strip()
obs_login = json.loads(subprocess.check_output(
    f'''curl -s -b {obs_jar} -c {obs_jar} -X POST "{BASE}/auth/login" -H "Content-Type: application/json" -H "X-CSRF-Token: {obs_csrf}" -d '{{"email": "{obs_email}", "password": "Obs-pass-2026!"}}' ''',
    shell=True, text=True))
check("Наблюдатель вошёл", "user" in obs_login, obs_login)
obs_keys = json.loads(subprocess.check_output(f'curl -s -b {obs_jar} "{BASE}/api-keys"', shell=True, text=True))
check("Наблюдателю ключи недоступны (403)", obs_keys.get("error", {}).get("code") == "FORBIDDEN", obs_keys)

# ─── Создание ключа ───
created = api("POST", "/api-keys", {"name": f"Сайт {SUF}", "rateLimitPerMin": 60})
check("Создание API-ключа", "secret" in created, created)
SECRET = created.get("secret", "")
check("Ключ имеет формат ck_...", SECRET.startswith("ck_"), SECRET)
keys_list = api("GET", "/api-keys").get("items", [])
check("Список ключей не содержит секрета", all("secret" not in k and "keyHash" not in k for k in keys_list))
key_entry = next((k for k in keys_list if k["id"] == created["key"]["id"]), None)
check("В списке — префикс ключа", key_entry and key_entry["keyPrefix"] in SECRET, key_entry)

# ─── Ошибки авторизации ───
bad, _ = public_post({"name": "X", "phone": "+79990001122"}, key="ck_invalid0000000000000000000000000000")
check("Неверный ключ → 401", bad.get("error", {}).get("code") == "UNAUTHORIZED", bad)
no_key, _ = public_post({"name": "X", "phone": "+79990001122"})
check("Без ключа → 401", no_key.get("error", {}).get("code") == "UNAUTHORIZED", no_key)

# ─── Сценарий 18: получение лида с внешнего сайта ───
payload = {
    "name": f"Иван Сайтов {SUF}",
    "phone": PHONE_MAIN,
    "email": f"saitov{SUF}@example.com",
    "company": "ООО Внешний Сайт",
    "message": "Интересует коммерческое предложение",
    "source": "website",
}
lead_resp, _ = public_post(payload, key=SECRET)
check("Лид с сайта создан (201)", lead_resp.get("status") == "created", lead_resp)
lead_id = lead_resp.get("leadId")
check("Ответ содержит leadId", bool(lead_id))

lead = api("GET", f"/leads/{lead_id}").get("lead", {})
check("Лид найден в CRM", lead.get("id") == lead_id, lead.get("title"))
check("Статус лида — «Новый» (первичный)", lead.get("statusKind") == "OPEN" and lead.get("statusName"), lead)
check("Источник сохранён", lead.get("sourceName") == "website", lead)
check("Телефон нормализован", (lead.get("phoneNormalized") or "").startswith("+7"), lead.get("phoneNormalized"))
check("Ответственный назначен (ROUND_ROBIN)", lead.get("responsibleId") not in (None, ""), lead.get("responsibleId"))

# Уведомление ответственному — проверяется ниже после FIXED_USER (round-robin назначает произвольного сотрудника)
users = api("GET", "/users/options")
admin_id = users["items"][0]["id"]

# ─── Дедупликация ───
dup_resp, _ = public_post({"name": "Иван Дубль", "phone": PHONE_MAIN, "source": "website"}, key=SECRET)
check("Дубль по телефону → 200 duplicate", dup_resp.get("duplicate") is True, dup_resp)
check("Дубль возвращает тот же leadId", dup_resp.get("leadId") == lead_id, dup_resp)

# ─── Идемпотентность ───
idem_key = f"site-{SUF}-req-1"
idem_payload = {"name": f"Пётр Идемпотент {SUF}", "phone": f"+7 999 777-{SUF}", "source": "website"}
idem_resp, _ = public_post(idem_payload, key=SECRET, idem=idem_key)
check("Идемпотентный запрос создал лид", idem_resp.get("status") == "created", idem_resp)
idem2, _ = public_post({"name": "Другой", "phone": "+7 999 555-00-00"}, key=SECRET, idem=idem_key)
check("Повтор с тем же Idempotency-Key → сохранённый результат", idem2.get("status") == "idempotent" and idem2.get("leadId") == idem_resp.get("leadId"), idem2)

# ─── Валидация ───
bad_phone, _ = public_post({"name": "Тест", "phone": "абракадабра", "source": "website"}, key=SECRET)
check("Некорректный телефон → 400", bad_phone.get("error", {}).get("code") == "VALIDATION_ERROR", bad_phone)
no_contact, _ = public_post({"name": "Тест без контакта"}, key=SECRET)
check("Без телефона и email → 400", no_contact.get("error", {}).get("code") == "VALIDATION_ERROR", no_contact)

# ─── Правило распределения по источнику ───
sources = api("GET", "/lead-sources").get("items", [])
website_src = next((s for s in sources if s["name"] == "website"), None)
check("Источник «website» создался автоматически", website_src is not None, [s["name"] for s in sources][:10])

rule_manual = api("POST", "/settings/distribution", {"sourceId": website_src["id"], "mode": "MANUAL"})
check("Правило MANUAL для источника", "id" in rule_manual, rule_manual)
phone_manual = f"+7 999 {SUF[:3]}-{SUF[3:]}".replace(f"+7 999 {SUF[:3]}-{SUF[3:]}", f"+7 999 {str(int(SUF)+1)[:3]}-{str(int(SUF)+1)[3:]}")
manual_resp, _ = public_post({"name": f"Ручной {SUF}", "phone": phone_manual, "source": "website"}, key=SECRET)
check("Правило приоритетнее режима: ответственный отсутствует", manual_resp.get("responsibleId") in (None,), manual_resp)
manual_lead = api("GET", f"/leads/{manual_resp.get('leadId')}")
check("Лид в MANUAL без ответственного", manual_lead.get("responsibleId") is None, manual_lead.get("responsibleId"))

rule_fixed = api("POST", "/settings/distribution", {"sourceId": website_src["id"], "mode": "FIXED_USER", "fixedUserId": obs["user"]["id"]})
check("Правило FIXED_USER", rule_fixed.get("mode") == "FIXED_USER", rule_fixed)
phone_fixed = f"+7 999 {str(int(SUF)+2)[:3]}-{str(int(SUF)+2)[3:]}"
fixed_resp, _ = public_post({"name": f"Фикс {SUF}", "phone": phone_fixed, "source": "website"}, key=SECRET)
check("FIXED_USER назначает указанного сотрудника", fixed_resp.get("responsibleId") == obs["user"]["id"], fixed_resp)

# Уведомление назначенному — входим под его учёткой и проверяем
obs_jar2 = "/tmp/jar-obs7-2.txt"
subprocess.run(f'curl -s -c {obs_jar2} "{BASE}/auth/me" > /dev/null', shell=True)
obs_csrf2 = subprocess.check_output(f"grep crm_csrf {obs_jar2} | awk '{{print $7}}'", shell=True, text=True).strip()
subprocess.run(
    f'''curl -s -b {obs_jar2} -c {obs_jar2} -X POST "{BASE}/auth/login" -H "Content-Type: application/json" -H "X-CSRF-Token: {obs_csrf2}" -d '{{"email": "{obs_email}", "password": "Obs-pass-2026!"}}' > /dev/null''',
    shell=True)
obs_notifs = json.loads(subprocess.check_output(f'curl -s -b {obs_jar2} "{BASE}/notifications"', shell=True, text=True))
notif_ok = any(n["type"] == "api_lead_created" and n["entityId"] == fixed_resp.get("leadId") for n in obs_notifs.get("items", []))
check("Уведомление ответственному о новом лиде", notif_ok, len(obs_notifs.get("items", [])))

# Ошибка валидации правила
bad_rule = api("POST", "/settings/distribution", {"sourceId": website_src["id"], "mode": "FIXED_USER"})
check("FIXED_USER без сотрудника → 400", bad_rule.get("error", {}).get("code") == "VALIDATION_ERROR", bad_rule)

# ─── Отзыв ключа ───
key_id = created["key"]["id"]
revoked = api("POST", f"/api-keys/{key_id}/revoke")
check("Отзыв ключа", revoked.get("revokedAt") is not None, revoked)
rev_resp, _ = public_post({"name": "После отзыва", "phone": "+7 999 000-00-00"}, key=SECRET)
check("Отозванный ключ → 401", rev_resp.get("error", {}).get("code") == "UNAUTHORIZED", rev_resp)

# ─── Логи ───
logs = api("GET", "/integration-logs").get("items", [])
check("Логи содержат запросы", len(logs) >= 5, len(logs))
status_codes = {log["statusCode"] for log in logs}
check("Логи фиксируют 201/200/400/401", {201, 200, 400, 401}.issubset(status_codes), status_codes)
check("Лог содержит сводку payload", any(log["payloadSummary"] for log in logs))

# ─── Rate-limit ───
limited = api("POST", "/api-keys", {"name": f"Лимит {SUF}", "rateLimitPerMin": 3})
check("Ключ с лимитом 3 создан", "secret" in limited, limited)
LIMIT_KEY = limited.get("secret", "")
codes = []
for i in range(5):
    resp, _ = public_post({"name": f"Лимит {i} {SUF}", "phone": f"+7999{SUF}{i:02d}"}, key=LIMIT_KEY)
    codes.append(resp.get("status") or resp.get("error", {}).get("code"))
check("Rate-limit: 429 после превышения лимита", "RATE_LIMITED" in codes, codes)
check("Первые 3 запроса прошли", codes[0:3] == ["created", "created", "created"], codes)

# ─── Очистка правила источника (возврат общего режима) ───
del_rule = api("DELETE", "/settings/distribution", {"id": rule_fixed["id"]})
check("Удаление правила", del_rule.get("ok") is True, del_rule)

print("\n==== Этап 7 API: " + str(sum(1 for _, ok in results if ok)) + "/" + str(len(results)) + " ====")

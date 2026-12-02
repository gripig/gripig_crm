#!/usr/bin/env python3
"""Тесты этапа 4: лиды — CRUD, Kanban, статусы, массовые операции, конвертация (§22 сценарии 8-11)."""
import json
import random
import subprocess

BASE = "http://127.0.0.1:3000/api/v1"
SUF = str(random.randint(100000, 999999))

CSRF = subprocess.check_output("grep crm_csrf /tmp/crm-cookies.txt | awk '{print $7}'", shell=True, text=True).strip()

def api(method, path, body=None):
    cmd = f'''curl -s -b /tmp/crm-cookies.txt -X {method} "{BASE}{path}" -H "Content-Type: application/json" -H "X-CSRF-Token: {CSRF}"'''
    if body is not None:
        cmd += f" -d '{json.dumps(body, ensure_ascii=False)}'"
    out = subprocess.check_output(cmd, shell=True, text=True)
    try:
        return json.loads(out)
    except json.JSONDecodeError:
        return {"raw": out[:200]}

results = []
def check(name, cond, detail=""):
    results.append((name, bool(cond)))
    print(("OK  " if cond else "FAIL") + " | " + name + (f" | {str(detail)[:250]}" if detail and not cond else ""))

# ─── Статусы ───
statuses = api("GET", "/settings/lead-statuses")
check("Список статусов лидов (не меньше 8 из seed)", len(statuses.get("items", [])) >= 8, len(statuses.get("items", [])))
initial = next((s for s in statuses["items"] if s["isInitial"]), None)
converted = next((s for s in statuses["items"] if s["kind"] == "CONVERTED"), None)
check("Есть первичный статус и статус Конвертирован", initial and converted)

new_status = api("POST", "/settings/lead-statuses", {"name": f"Проверка-{SUF}", "color": "#ff0000", "kind": "OPEN"})
check("Создание статуса", "id" in new_status, new_status)
dup_status = api("POST", "/settings/lead-statuses", {"name": f"Проверка-{SUF}"})
check("Дубль названия статуса отклоняется", dup_status.get("error", {}).get("code") == "CONFLICT", dup_status)

statuses_fresh = api("GET", "/settings/lead-statuses")
reordered = api("POST", "/settings/lead-statuses/reorder", {"ids": [s["id"] for s in reversed(statuses_fresh["items"])]})
check("Переупорядочивание статусов", reordered.get("ok") is True, reordered)
api("POST", "/settings/lead-statuses/reorder", {"ids": [s["id"] for s in statuses_fresh["items"]]})  # вернуть порядок

updated_status = api("PATCH", f"/settings/lead-statuses/{new_status['id']}", {"name": f"Проверка2-{SUF}", "isInitial": True})
check("Редактирование статуса + первичный переносится", updated_status.get("isInitial") is True, updated_status)
api("PATCH", f"/settings/lead-statuses/{initial['id']}", {"isInitial": True})  # вернуть первичный

# ─── Создание лида (§22 сценарий 8) ───
lead = api("POST", "/leads", {
    "title": f"Заявка с сайта {SUF}",
    "clientName": "Иванов Пётр",
    "phone": f"+7 906 {SUF[:3]}-{SUF[3:]}-00",
    "email": f"ivanov{SUF}@lead-test.ru",
    "companyName": f"ООО ЛидТест-{SUF}",
    "comment": "Интересуется доставкой",
})
check("Создание лида в первичном статусе", "id" in lead and lead.get("statusId") == initial["id"], lead)
lead_id = lead.get("id")

bad_lead = api("POST", "/leads", {"title": "Плохой", "phone": "abc"})
check("Некорректный телефон отклоняется", bad_lead.get("error", {}).get("code") == "VALIDATION_ERROR", bad_lead)

lost_status = next(s for s in statuses["items"] if s["kind"] == "LOST")
closed_lead = api("POST", "/leads", {"title": "Закрытый", "statusId": lost_status["id"]})
check("Новый лид нельзя поместить в закрытый статус", closed_lead.get("error", {}).get("code") == "VALIDATION_ERROR", closed_lead)

# ─── Перемещение по статусам (§22 сценарий 9) ───
in_work = next(s for s in statuses["items"] if s["name"] == "В работе")
moved = api("PATCH", f"/leads/{lead_id}", {"statusId": in_work["id"]})
check("Перемещение лида в «В работе» (drag-and-drop)", moved.get("statusId") == in_work["id"], moved)

to_converted = api("PATCH", f"/leads/{lead_id}", {"statusId": converted["id"]})
check("Перевод в Конвертирован вручную запрещён", to_converted.get("error", {}).get("code") == "VALIDATION_ERROR", to_converted)

# ─── Kanban ───
kanban = api("GET", "/leads/kanban?perColumn=30")
cols = {c["id"]: c for c in kanban.get("columns", [])}
statuses_now = api("GET", "/settings/lead-statuses")
check("Kanban: колонки по всем статусам", len(kanban.get("columns", [])) == len(statuses_now["items"]), len(kanban.get("columns", [])))
check("Kanban: лид в колонке «В работе»", any(c["id"] == lead_id for c in cols.get(in_work["id"], {}).get("cards", [])))
check("Kanban: счётчик колонки > 0", cols.get(in_work["id"], {}).get("total", 0) >= 1)
check("Kanban: карточка содержит телефон и ответственного", all(k in cols[in_work["id"]]["cards"][0] for k in ("phone", "responsibleName", "createdAt")))

# ─── Редактирование и история ───
edited = api("PATCH", f"/leads/{lead_id}", {"title": f"Заявка {SUF} (ред.)", "clientName": "Иванов Пётр Сергеевич"})
check("Редактирование лида", edited.get("clientName") == "Иванов Пётр Сергеевич", edited)

hist = api("GET", f"/history?entityType=LEAD&entityId={lead_id}")
actions = [h["action"] for h in hist.get("items", [])]
check("История: created, status_changed, updated записаны", "created" in actions and "status_changed" in actions and "updated" in actions, actions)

# ─── Комментарии ───
comment = api("POST", "/comments", {"entityType": "LEAD", "entityId": lead_id, "body": f"Клиент перезвонить после 15:00-{SUF}"})
check("Комментарий добавлен", comment.get("comment", {}).get("body", "").endswith(SUF), comment)
comments = api("GET", f"/comments?entityType=LEAD&entityId={lead_id}")
check("Комментарий в списке карточки", comments.get("total") if "total" in comments else len(comments.get("items", [])) >= 1, comments)

# ─── Массовые операции ───
lead2 = api("POST", "/leads", {"title": f"Лид-2 {SUF}", "clientName": "Второй клиент"})
lead3 = api("POST", "/leads", {"title": f"Лид-3 {SUF}", "clientName": "Третий клиент"})
new_source_ok = api("GET", "/lead-sources")
bulk = api("PATCH", "/leads/bulk", {"ids": [lead2["id"], lead3["id"]], "statusId": in_work["id"]})
check("Массовое изменение статуса", bulk.get("updated") == 2, bulk)
users = api("GET", "/users/options")
admin_id = users["items"][0]["id"]
bulk2 = api("PATCH", "/leads/bulk", {"ids": [lead2["id"]], "responsibleId": admin_id})
check("Массовое изменение ответственного", bulk2.get("updated") == 1, bulk2)
bulk_conv = api("PATCH", "/leads/bulk", {"ids": [lead2["id"]], "statusId": converted["id"]})
check("Массовый перевод в Конвертирован запрещён", bulk_conv.get("error", {}).get("code") == "VALIDATION_ERROR", bulk_conv)

# ─── Конвертация (§22 сценарий 11) ───
conv = api("POST", f"/leads/{lead_id}/convert", {"amount": "150 000,50", "dealTitle": f"Сделка по заявке {SUF}"})
check("Конвертация выполнена", "dealId" in conv, conv)
check("Контакт и компания созданы при конвертации", conv.get("contactCreated") is True and conv.get("companyCreated") is True, conv)

after = api("GET", f"/leads/{lead_id}")
check("Лид в статусе Конвертирован", after.get("lead", {}).get("statusKind") == "CONVERTED", after.get("lead", {}).get("statusKind"))
check("convertedAt установлен", after.get("lead", {}).get("convertedAt") is not None)
check("Связь лида с контактом сохранена", after.get("lead", {}).get("contactId") == conv.get("contactId"))

conv2 = api("POST", f"/leads/{lead_id}/convert", {})
check("Повторная конвертация отклоняется", conv2.get("error", {}).get("code") == "CONFLICT", conv2)
status_back = api("PATCH", f"/leads/{lead_id}", {"statusId": in_work["id"]})
check("Конвертированный лид не меняет статус", status_back.get("error", {}).get("code") == "VALIDATION_ERROR", status_back)

# Сделка создалась в первой воронке с первым этапом — проверим карточку лида
card = api("GET", f"/leads/{lead_id}")
check("В карточке лида есть сделка", len(card.get("deals", [])) == 1, card.get("deals"))
check("Сумма сделки сохранена", abs(float(card.get("deals", [{}])[0].get("amount") or 0) - 150000.5) < 0.01, card.get("deals"))

# Дубль лида по телефону отклоняется с понятным сообщением
lead_dup = api("POST", "/leads", {"title": f"Повторное обращение {SUF}", "phone": lead["phone"]})
check("Дубль лида по телефону отклоняется", lead_dup.get("error", {}).get("code") == "CONFLICT", lead_dup)

# Конвертация без дублей контакта: второй лид с тем же email → привязка к тому же контакту
lead_dup2 = api("POST", "/leads", {"title": f"Повторное обращение {SUF}", "phone": f"+7 906 {SUF[:3]}-{SUF[3:]}-01", "email": lead["email"]})
conv_dup = api("POST", f"/leads/{lead_dup2['id']}/convert", {})
check("Повторная конвертация привязывается к существующему контакту (по email)", conv_dup.get("contactCreated") is False and conv_dup.get("contactId") == conv.get("contactId"), conv_dup)

# ─── Удаление / корзина / восстановление ───
dl = api("DELETE", f"/leads/{lead2['id']}")
check("Мягкое удаление лида", dl.get("ok") is True, dl)
trash = api("GET", "/leads?deleted=true")
check("Корзина содержит удалённый лид", any(i["id"] == lead2["id"] for i in trash.get("items", [])), trash.get("total"))
rs = api("POST", f"/leads/{lead2['id']}/restore")
check("Восстановление лида", rs.get("id") == lead2["id"], rs)

print("\n==== Этап 4 API: " + str(sum(1 for _, ok in results if ok)) + "/" + str(len(results)) + " ====")

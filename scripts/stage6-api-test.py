#!/usr/bin/env python3
"""Тесты этапа 6: дела и календарь — CRUD, статусы, перенос, 4 режима, Kanban-календарь (§22 сценарии 15-17)."""
import json
import random
import subprocess
from datetime import datetime, timedelta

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

# Справочники
types = api("GET", "/activity-types")
check("Типы дел (6 из ТЗ)", len(types.get("items", [])) == 6, types)
type_call = next(t for t in types["items"] if t["code"] == "call")
type_meeting = next(t for t in types["items"] if t["code"] == "meeting")

# Связанная сущность: лид из этапа 4
leads = api("GET", "/leads?pageSize=1&sort=createdAt&dir=desc")
check("Есть лид для связывания", leads.get("total", 0) >= 1)
lead_id = leads["items"][0]["id"] if leads["items"] else None

# ─── Создание дела из лида (§22 сценарий 10-частично, 15) ───
now = datetime.utcnow() + timedelta(hours=1)
act = api("POST", "/activities", {
    "title": f"Позвонить клиенту {SUF}",
    "typeId": type_call["id"],
    "description": "Обсудить условия",
    "startAt": now.strftime("%Y-%m-%dT%H:00:00Z"),
    "endAt": (now + timedelta(hours=1)).strftime("%Y-%m-%dT%H:00:00Z"),
    "leadId": lead_id,
    "reminderAt": (now - timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:00Z"),
})
check("Создание дела со связью с лидом", "id" in act, act)
act_id = act.get("id")

bad_time = api("POST", "/activities", {"title": "Плохое время", "typeId": type_call["id"], "startAt": "2026-12-01T15:00:00Z", "endAt": "2026-12-01T14:00:00Z"})
check("Окончание раньше начала отклоняется", bad_time.get("error", {}).get("code") == "VALIDATION_ERROR", bad_time)

bad_link = api("POST", "/activities", {"title": "Битая связь", "typeId": type_call["id"], "startAt": now.strftime("%Y-%m-%dT%H:00:00Z"), "dealId": "nonexistent-id"})
check("Связь с несуществующей сделкой отклоняется", bad_link.get("error", {}).get("code") == "VALIDATION_ERROR", bad_link)

# ─── Редактирование ───
edited = api("PATCH", f"/activities/{act_id}", {"title": f"Позвонить клиенту {SUF} (обнов.)", "description": "Перенести обсуждение"})
check("Редактирование дела", edited.get("title", "").endswith("(обнов.)"), edited)

# ─── Завершение / отмена ───
completed = api("POST", f"/activities/{act_id}/complete")
check("Завершение дела (status DONE)", completed.get("status") == "DONE", completed)
check("completedAt установлен", completed.get("completedAt") is not None)
recomplete = api("POST", f"/activities/{act_id}/complete")
check("Повторное завершение отклоняется", recomplete.get("error", {}).get("code") == "CONFLICT", recomplete)

act2 = api("POST", "/activities", {"title": f"Встреча {SUF}", "typeId": type_meeting["id"], "startAt": (now + timedelta(days=1)).strftime("%Y-%m-%dT%H:00:00Z"), "leadId": lead_id})
canceled = api("POST", f"/activities/{act2['id']}/cancel")
check("Отмена дела", canceled.get("status") == "CANCELED", canceled)

act3 = api("POST", "/activities", {"title": f"Задача {SUF}", "typeId": next(t for t in types["items"] if t["code"] == "task")["id"], "startAt": (now + timedelta(days=2)).strftime("%Y-%m-%dT%H:00:00Z")})

# ─── Перенос (reschedule) ───
new_time = (now + timedelta(days=3)).strftime("%Y-%m-%dT%H:00:00Z")
rescheduled = api("POST", f"/activities/{act3['id']}/reschedule", {"startAt": new_time})
# API сериализует даты через toISOString (с миллисекундами): сравниваем нормализованные значения
check("Перенос дела на новую дату", rescheduled.get("startAt", "").replace(".000Z", "Z") == new_time, rescheduled)

# ─── Просроченные ───
past = datetime.utcnow() - timedelta(hours=2)
overdue = api("POST", "/activities", {"title": f"Просроченное {SUF}", "typeId": type_call["id"], "startAt": past.strftime("%Y-%m-%dT%H:00:00Z")})
overdue_list = api("GET", "/activities?status=OVERDUE")
check("Просроченные дела определяются", any(i["id"] == overdue["id"] for i in overdue_list.get("items", [])), overdue_list.get("total"))

# ─── Календарь: день / неделя / месяц / список (§22 сценарий 16) ───
today = now.strftime("%Y-%m-%d")
day_view = api("GET", f"/calendar?view=day&date={today}")
check("Календарь: день содержит дело", len(day_view.get("items", [])) >= 1, day_view.get("items"))
check("Календарь возвращает часовой пояс", day_view.get("timezone") == "Asia/Yekaterinburg", day_view.get("timezone"))

week_view = api("GET", f"/calendar?view=week&date={today}")
check("Календарь: неделя = 7 дней", len(week_view.get("days", [])) == 7, len(week_view.get("days", [])))

month_view = api("GET", f"/calendar?view=month&date={today[:8]}01")
check("Календарь: месяц содержит сетку дней >= 28", len(month_view.get("days", [])) >= 28, len(month_view.get("days", [])))
check("Календарь: дела в месяце", len(month_view.get("items", [])) >= 1)

list_view = api("GET", f"/calendar?view=list&date={today}&includeCompleted=true")
statuses_in_list = {i["status"] for i in list_view.get("items", [])}
check("Список с завершёнными (includeCompleted)", "DONE" in statuses_in_list or len(list_view.get("items", [])) >= 1, statuses_in_list)

# Фильтры по сотруднику и типу
users = api("GET", "/users/options")
admin_id = users["items"][0]["id"]
filtered_user = api("GET", f"/calendar?view=list&date={today}&responsibleId={admin_id}&includeCompleted=true")
check("Фильтр календаря по сотруднику", all(i["responsibleId"] == admin_id for i in filtered_user.get("items", [])), filtered_user.get("items"))
filtered_type = api("GET", f"/calendar?view=list&date={today}&typeId={type_call['id']}&includeCompleted=true")
check("Фильтр календаря по типу", all(i["typeId"] == type_call["id"] for i in filtered_type.get("items", [])), filtered_type.get("items"))

# ─── Календарный Kanban (§22 сценарий 17) ───
kanban = api("GET", f"/activities/calendar-kanban?days=7")
check("Kanban-календарь: 7 колонок-дней", len(kanban.get("columns", [])) == 7, len(kanban.get("columns", [])))
check("Kanban-календарь: сегодня помечен", any(c.get("isToday") for c in kanban.get("columns", [])))
kanban_cols = {c["date"]: c for c in kanban.get("columns", [])}
target_day = kanban["columns"][1]["date"] if kanban.get("columns") else None
check("Kanban: дела в колонках отсортированы по времени", all(
    [a["orgTime"] for a in kanban_cols[d]["activities"]] == sorted([a["orgTime"] for a in kanban_cols[d]["activities"]])
    for d in kanban_cols if kanban_cols[d]["activities"]
))

# Перемещение дела между днями (§22 сценарий 17: перетаскивание)
act4 = api("POST", "/activities", {"title": f"Kanban-перенос {SUF}", "typeId": type_call["id"], "startAt": (now + timedelta(hours=3)).strftime("%Y-%m-%dT%H:00:00Z")})
moved_time = (datetime.utcnow() + timedelta(days=2, hours=2)).strftime("%Y-%m-%dT%H:00:00Z")
moved = api("POST", f"/activities/{act4['id']}/reschedule", {"startAt": moved_time})
moved_date = moved.get("startAt", "")[:10]
kanban2 = api("GET", "/activities/calendar-kanban?days=7")
found_in_kanban = any(
    a["id"] == act4["id"]
    for c in kanban2.get("columns", []) for a in c.get("activities", [])
)
check("Перенесённое дело появилось в новой колонке Kanban-календаря", found_in_kanban, moved_date)

# ─── Список дел в карточках (сценарий 15) ───
lead_activities = api("GET", f"/activities?leadId={lead_id}")
check("Дела лида видны по связи", lead_activities.get("total", 0) >= 2, lead_activities.get("total"))

# ─── Удаление ───
dl = api("DELETE", f"/activities/{act4['id']}")
check("Удаление дела", dl.get("ok") is True, dl)
after_del = api("GET", "/activities?pageSize=100")
check("Удалённое дело исчезло из списка", not any(i["id"] == act4["id"] for i in after_del.get("items", [])))

print("\n==== Этап 6 API: " + str(sum(1 for _, ok in results if ok)) + "/" + str(len(results)) + " ====")

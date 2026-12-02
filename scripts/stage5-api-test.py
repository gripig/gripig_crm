#!/usr/bin/env python3
"""Тесты этапа 5: сделки — CRUD, Kanban, воронки/этапы, закрытие, массовые операции (§22 сценарии 12-14)."""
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

# ─── Воронки: чтение и управление (§22 сценарий 14) ───
default_pipelines = api("GET", "/pipelines")
check("Чтение воронок (seed: Основная)", len(default_pipelines.get("items", [])) >= 1, default_pipelines)

pipelines = api("GET", "/pipelines/settings")
main_pipeline = next((p for p in pipelines["items"] if p["isDefault"]), pipelines["items"][0])
check("Управление: список воронок с этапами", len(main_pipeline.get("stages", [])) >= 5, main_pipeline)

new_pipeline = api("POST", "/pipelines/settings", {"name": f"Воронка тестов-{SUF}", "isDefault": True})
check("Создание воронки + назначение основной", "id" in new_pipeline, new_pipeline)
new_pid = new_pipeline["id"]

pipelines2 = api("GET", "/pipelines/settings")
old_default = next((p for p in pipelines2["items"] if p["id"] == main_pipeline["id"]), None)
check("Основная воронка переключена", old_default["isDefault"] is False, old_default)

api("POST", "/pipelines/settings", {"name": "x"})  # шум
dup_pipeline = api("POST", "/pipelines/settings", {"name": f"Воронка тестов-{SUF}"})
check("Дубль названия воронки отклоняется", dup_pipeline.get("error", {}).get("code") == "CONFLICT", dup_pipeline)

# Этапы новой воронки
api("POST", f"/pipelines/{new_pid}/stages", {"name": "Первый контакт", "color": "#94a3b8", "kind": "OPEN"})
api("POST", f"/pipelines/{new_pid}/stages", {"name": "Переговоры", "color": "#0ea5e9", "kind": "OPEN"})
api("POST", f"/pipelines/{new_pid}/stages", {"name": "Успешно", "color": "#22c55e", "kind": "WON"})
api("POST", f"/pipelines/{new_pid}/stages", {"name": "Проиграна", "color": "#ef4444", "kind": "LOST"})
stages = api("GET", f"/pipelines/{new_pid}/stages")
check("Создание этапов (4)", len(stages.get("items", [])) == 4, stages)

stage_open1 = stages["items"][0]
stage_open2 = stages["items"][1]
stage_won = next(s for s in stages["items"] if s["kind"] == "WON")
stage_lost = next(s for s in stages["items"] if s["kind"] == "LOST")

# Переупорядочивание: закрытые этапы должны остаться в конце
bad_order = api("POST", f"/pipelines/{new_pid}/stages/reorder", {"ids": [stage_won["id"], stage_open1["id"], stage_open2["id"], stage_lost["id"]]})
check("Закрытый этап нельзя поставить до открытых", bad_order.get("error", {}).get("code") == "VALIDATION_ERROR", bad_order)
good_order = api("POST", f"/pipelines/{new_pid}/stages/reorder", {"ids": [stage_open2["id"], stage_open1["id"], stage_won["id"], stage_lost["id"]]})
check("Переупорядочивание этапов", good_order.get("ok") is True, good_order)

# Редактирование и удаление этапа с переносом
api("POST", f"/pipelines/{new_pid}/stages", {"name": "Лишний этап", "kind": "OPEN"})
stages2 = api("GET", f"/pipelines/{new_pid}/stages")
extra_stage = next(s for s in stages2["items"] if s["name"] == "Лишний этап")
renamed = api("PATCH", f"/pipelines/{new_pid}/stages/{extra_stage['id']}", {"name": "Переименованный"})
check("Редактирование этапа", renamed.get("ok") is True, renamed)

# ─── Создание сделки вручную (§22 сценарий 12) ───
deal = api("POST", "/deals", {
    "title": f"Продажа оборудования {SUF}",
    "amount": "320 000,00",
    "contactId": None,
    "pipelineId": new_pid,
    "expectedCloseDate": "2026-12-15",
    "comment": "Тестовая сделка",
})
check("Создание сделки в первом этапе", "id" in deal and deal.get("stageId") == stage_open2["id"], deal)
check("Сумма сохранена", abs(float(deal.get("amount") or 0) - 320000) < 0.01, deal.get("amount"))
deal_id = deal["id"]

bad_amount = api("POST", "/deals", {"title": "Плохая сумма", "amount": "abc"})
check("Некорректная сумма отклоняется", bad_amount.get("error", {}).get("code") == "VALIDATION_ERROR", bad_amount)
closed_create = api("POST", "/deals", {"title": "В успешные напрямую", "pipelineId": new_pid, "stageId": stage_won["id"]})
check("Создание сделки сразу в закрытый этап запрещено", closed_create.get("error", {}).get("code") == "VALIDATION_ERROR", closed_create)

# ─── Перемещение сделки (§22 сценарий 13) ───
moved = api("POST", f"/deals/{deal_id}/move", {"stageId": stage_open1["id"]})
check("Перемещение сделки на другой этап", moved.get("stageId") == stage_open1["id"], moved)

cross_pipeline = api("POST", f"/deals/{deal_id}/move", {"stageId": main_pipeline["stages"][0]["id"]})
check("Перемещение в этап чужой воронки запрещено", cross_pipeline.get("error", {}).get("code") == "VALIDATION_ERROR", cross_pipeline)
to_won = api("POST", f"/deals/{deal_id}/move", {"stageId": stage_won["id"]})
check("Drag в закрытый этап запрещён (нужно «Закрыть сделку»)", to_won.get("error", {}).get("code") == "VALIDATION_ERROR", to_won)

# ─── Kanban сделок ───
kanban = api("GET", f"/deals/kanban?pipelineId={new_pid}")
cols = {c["id"]: c for c in kanban.get("columns", [])}
stages_now = api("GET", f"/pipelines/{new_pid}/stages")
check("Kanban: колонки по этапам воронки", len(kanban.get("columns", [])) == len(stages_now["items"]), len(kanban.get("columns", [])))
check("Kanban: сделка в первой колонке", any(c["id"] == deal_id for c in cols.get(stage_open1["id"], {}).get("cards", [])))
check("Kanban: сумма колонки посчитана", float(cols[stage_open1["id"]]["amountSum"] or 0) > 300000, cols[stage_open1["id"]].get("amountSum"))

# ─── Редактирование и история этапов ───
edited = api("PATCH", f"/deals/{deal_id}", {"title": f"Продажа {SUF} (обновл.)", "amount": "350000"})
check("Редактирование сделки", abs(float(edited.get("amount") or 0) - 350000) < 0.01, edited)

hist = api("GET", f"/history?entityType=DEAL&entityId={deal_id}")
actions = [h["action"] for h in hist.get("items", [])]
check("История: created и stage_changed", "created" in actions and "stage_changed" in actions, actions)

# ─── Закрытие сделки ───
reasons = api("GET", "/loss-reasons")
check("Причины отказа (seed: 5)", len(reasons.get("items", [])) >= 5, reasons)

lost_no_reason = api("POST", f"/deals/{deal_id}/close", {"result": "LOST"})
check("Проигрыш без причины отклоняется", lost_no_reason.get("error", {}).get("code") == "VALIDATION_ERROR", lost_no_reason)

reason = reasons["items"][0]
closed_lost = api("POST", f"/deals/{deal_id}/close", {"result": "LOST", "lossReasonId": reason["id"]})
check("Закрытие: проигрыш с причиной", closed_lost.get("closeResult") == "LOST" and closed_lost.get("lossReasonId") == reason["id"], closed_lost)
check("Закрытие переместило на этап «Проиграна»", closed_lost.get("stageId") == stage_lost["id"], closed_lost.get("stageName"))

already_closed = api("POST", f"/deals/{deal_id}/close", {"result": "WON"})
check("Повторное закрытие отклоняется", already_closed.get("error", {}).get("code") == "CONFLICT", already_closed)
move_closed = api("POST", f"/deals/{deal_id}/move", {"stageId": stage_open1["id"]})
check("Закрытую сделку нельзя перемещать", move_closed.get("error", {}).get("code") == "VALIDATION_ERROR", move_closed)

closed_card = api("GET", f"/deals/{deal_id}")
check("История этапов содержит закрытие", any(h["action"] == "deal_closed" for h in closed_card.get("stageHistory", [])), closed_card.get("stageHistory"))

# Вторая сделка → успешное закрытие
deal2 = api("POST", "/deals", {"title": f"Успешная {SUF}", "pipelineId": new_pid})
closed_won = api("POST", f"/deals/{deal2['id']}/close", {"result": "WON"})
check("Закрытие: успешно", closed_won.get("closeResult") == "WON" and closed_won.get("stageId") == stage_won["id"], closed_won)

# ─── Массовые операции ───
deal3 = api("POST", "/deals", {"title": f"Масс-1 {SUF}", "pipelineId": new_pid})
deal4 = api("POST", "/deals", {"title": f"Масс-2 {SUF}", "pipelineId": new_pid})
bulk = api("PATCH", "/deals/bulk", {"ids": [deal3["id"], deal4["id"]], "stageId": stage_open1["id"]})
check("Массовая смена этапа", bulk.get("updated") == 2, bulk)
users = api("GET", "/users/options")
bulk_resp = api("PATCH", "/deals/bulk", {"ids": [deal3["id"]], "responsibleId": users["items"][0]["id"]})
check("Массовая смена ответственного", bulk_resp.get("updated") == 1, bulk_resp)

# ─── Причины отказа: управление ───
new_reason = api("POST", "/loss-reasons", {"name": f"Высокая конкуренция-{SUF}"})
check("Создание причины отказа", "id" in new_reason, new_reason)
dup_reason = api("POST", "/loss-reasons", {"name": f"Высокая конкуренция-{SUF}"})
check("Дубль причины отклоняется", dup_reason.get("error", {}).get("code") == "CONFLICT", dup_reason)
api("PATCH", f"/loss-reasons/{new_reason['id']}", {"name": f"Конкуренция-{SUF}"})
del_reason = api("DELETE", f"/loss-reasons/{new_reason['id']}")
check("Удаление неиспользуемой причины", del_reason.get("ok") is True, del_reason)
del_used = api("DELETE", f"/loss-reasons/{reason['id']}")
check("Удаление используемой причины запрещено", del_used.get("error", {}).get("code") == "CONFLICT", del_used)

# ─── Удаление этапа с переносом сделок (ТЗ §9) ───
api("POST", f"/pipelines/{new_pid}/stages", {"name": "Этап-на-удаление", "kind": "OPEN"})
stages3 = api("GET", f"/pipelines/{new_pid}/stages")
victim = next(s for s in stages3["items"] if s["name"] == "Этап-на-удаление")
api("POST", "/deals", {"title": "Сделка для переноса", "pipelineId": new_pid, "stageId": victim["id"]})
delete_no_target = api("DELETE", f"/pipelines/{new_pid}/stages/{victim['id']}")
check("Удаление этапа со сделками без цели отклоняется", delete_no_target.get("error", {}).get("code") == "VALIDATION_ERROR", delete_no_target)
delete_with_target = api("DELETE", f"/pipelines/{new_pid}/stages/{victim['id']}?targetStageId={stage_open1['id']}")
check("Удаление этапа с переносом сделок", delete_with_target.get("ok") is True, delete_with_target)
stages4 = api("GET", f"/pipelines/{new_pid}/stages")
check("Этап удалён из списка", not any(s["id"] == victim["id"] for s in stages4["items"]))

# ─── Удаление воронки ───
del_pipeline = api("DELETE", f"/pipelines/{new_pid}")
check("Удаление воронки со сделками запрещено", del_pipeline.get("error", {}).get("code") == "CONFLICT", del_pipeline)

# ─── Корзина сделок ───
dl = api("DELETE", f"/deals/{deal3['id']}")
check("Мягкое удаление сделки", dl.get("ok") is True, dl)
trash = api("GET", "/deals?deleted=true")
check("Корзина сделок", any(i["id"] == deal3["id"] for i in trash.get("items", [])), trash.get("total"))
rs = api("POST", f"/deals/{deal3['id']}/restore")
check("Восстановление сделки", rs.get("id") == deal3["id"], rs)

print("\n==== Этап 5 API: " + str(sum(1 for _, ok in results if ok)) + "/" + str(len(results)) + " ====")

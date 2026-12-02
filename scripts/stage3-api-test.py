#!/usr/bin/env python3
"""Smoke-тест API этапа 3 (контакты, компании, импорт). База: суперпользователь."""
import json
import subprocess

BASE = "http://127.0.0.1:3000/api/v1"
C = "-b /tmp/crm-cookies.txt"
H = '-H "Content-Type: application/json"'
CSRF = subprocess.check_output("grep crm_csrf /tmp/crm-cookies.txt | awk '{print $7}'", shell=True, text=True).strip()
CSRF_H = f"-H 'X-CSRF-Token: {CSRF}'"

from urllib.parse import quote

def api(method, path, body=None, extra=""):
    cmd = f'curl -s {C} {H} {extra} -X {method} "{BASE}{path}"'
    if body is not None:
        cmd += f" -d '{json.dumps(body, ensure_ascii=False)}'"
    out = subprocess.check_output(cmd + " -H 'X-CSRF-Token: " + CSRF + "'", shell=True, text=True)
    try:
        return json.loads(out)
    except json.JSONDecodeError:
        return {"raw": out[:200]}

import random
SUF = str(random.randint(1000, 9999))
INN1 = "7701" + SUF + f"{random.randint(0, 9999):04d}"  # 12 цифр
PHONE1 = f"+7 912 {SUF[:3]}-{SUF[2:]}-11"
PHONE1_NORM = "+" + "".join(ch for ch in PHONE1 if ch.isdigit())
PHONE2 = f"8 (912) {SUF[:3]}-{SUF[2:]}-12"
results = []
def check(name, cond, detail=""):
    results.append((name, bool(cond), detail))
    print(("OK  " if cond else "FAIL") + " | " + name + (f" | {detail}" if detail and not cond else ""))

# ─── Компании ───
comp = api("POST", "/companies", {"name": f'ООО "Ромашка-{SUF}"', "inn": INN1, "phone": "+7 495 111-22-33", "email": "info@romashka.ru"})
check("Создание компании", "id" in comp, comp)
comp_id = comp.get("id")

dups = api("GET", f"/companies/duplicates?name={quote(f'ООО Ромашка-{SUF}')}&excludeId={comp_id}")
check("Дубликат компании по названию (нормализация кавычек и юр. формы)", isinstance(dups.get("duplicates"), list) and len(dups["duplicates"]) == 0, dups)

dup2 = api("POST", "/companies", {"name": f"Другая Ромашка-{SUF}", "inn": INN1})
check("Создание дубля компании отклоняется (уникальный ИНН)", dup2.get("error", {}).get("code") == "CONFLICT", dup2)

up = api("PATCH", f"/companies/{comp_id}", {"website": "romashka.ru", "physicalAddress": "г. Москва, ул. Ленина 1"})
check("Редактирование компании", up.get("website") == "romashka.ru", up)

# ─── Контакты ───
c1 = api("POST", "/contacts", {"firstName": "Иван", "lastName": f"Петров-{SUF}", "phone": PHONE1, "email": "ivan@romashka.ru", "companyId": comp_id, "position": "Директор"})
check("Создание контакта", "id" in c1, c1)
c1_id = c1.get("id")

c2 = api("POST", "/contacts", {"firstName": "Анна", "lastName": "Смирнова", "phone": PHONE2, "email": "anna@romashka.ru", "companyId": comp_id})
check("Создание второго контакта", "id" in c2, c2)
c2_id = c2.get("id")

d = api("GET", f"/contacts/duplicates?phone={quote(PHONE1)}")
check("Поиск дублей по телефону", any(x.get("id") == c1_id for x in d.get("duplicates", [])), d)

bad_phone = api("POST", "/contacts", {"firstName": "Тест", "phone": "abc"})
check("Некорректный телефон отклоняется", bad_phone.get("error", {}).get("code") == "VALIDATION_ERROR", bad_phone)

bad_dup = api("POST", "/contacts", {"firstName": "Иван2", "phone": PHONE1_NORM})
check("Уникальность телефона: дубль отклоняется", bad_dup.get("error", {}).get("code") == "CONFLICT", bad_dup)

lst = api("GET", f"/contacts?q={quote(f'Петров-{SUF}')}")
check("Поиск контактов по фамилии", lst.get("total") == 1, lst)

# объединение
mg = api("POST", "/contacts/merge", {"primaryId": c1_id, "mergedId": c2_id})
check("Объединение контактов", mg.get("primary", {}).get("id") == c1_id, mg)
merged_after = api("GET", f"/contacts/{c2_id}")
check("Объединённый скрыт из карточек", merged_after.get("contact", {}).get("mergedIntoId") == c1_id, merged_after)
# Перенос пустого поля: primary без email + объединяемый с email
c3 = api("POST", "/contacts", {"firstName": "Тест", "lastName": f"БезПочты-{SUF}", "phone": f"+7912{SUF}0091"})
c4 = api("POST", "/contacts", {"firstName": "Тест", "lastName": f"СПочтой-{SUF}", "phone": f"+7912{SUF}0092", "email": "pochta@test.ru", "position": "Бухгалтер"})
mg2 = api("POST", "/contacts/merge", {"primaryId": c3.get("id"), "mergedId": c4.get("id")})
check("Пустые поля перенесены из объединённого", mg2.get("primary", {}).get("email") == "pochta@test.ru" and mg2.get("primary", {}).get("position") == "Бухгалтер", mg2)

# ─── История ───
hist = api("GET", f"/history?entityType=CONTACT&entityId={c1_id}")
check("История изменений контакта", hist.get("total", 0) >= 2, hist.get("total"))

# ─── Экспорт ───
csv_out = subprocess.check_output(f'curl -s {C} "{BASE}/contacts/export?format=csv"', shell=True, text=True)
check("Экспорт CSV (BOM, заголовок, данные)", csv_out.startswith("\ufeffФамилия") and f"Петров-{SUF}" in csv_out, csv_out[:120])

# ─── Импорт ───
import pathlib
xlsx_path = "/tmp/import-test.xlsx"
sys_path = "/tmp/import-test-cp1251.csv"

subprocess.check_output([
    "python3", "-c", """import sys
SUF = sys.argv[1]
PHONE1 = sys.argv[2]
import openpyxl
wb = openpyxl.Workbook(); ws = wb.active
ws.append(['Фамилия', 'Имя', 'Телефон', 'Эл. почта', 'Компания'])
ws.append(['Козлов', 'Пётр', f'+7912{SUF}0001', f'kozlov{SUF}@medved.ru', 'ООО Медведь'])
ws.append(['Козлова', 'Ольга', f'8912{SUF}002', '', 'ООО Медведь'])
ws.append(['', 'Безфамильный', '', 'not-an-email', ''])
ws.append(['Дубльный', 'Иван', PHONE1, '', ''])
wb.save('/tmp/import-test.xlsx')
import codecs
data = f'Фамилия;Имя;Телефон;Email\\nСидоров;Сидор;+7912{SUF}0005;sidorov{SUF}@test.ru\\n'
open('/tmp/import-test-cp1251.csv','wb').write(codecs.BOM_UTF8 + data.encode('cp1251'))
""", SUF, PHONE1
])

up1 = subprocess.check_output(f'''curl -s {C} {CSRF_H} -X POST "{BASE}/contacts/import/analyze" -F "file=@{xlsx_path}"''', shell=True, text=True)
analyze = json.loads(up1)
check("Импорт: разбор файла (4 строки, 5 столбцов)", analyze.get("totalRows") == 4 and len(analyze.get("columns", [])) == 5, analyze)
check("Импорт: автосопоставление столбцов", analyze.get("mapping", {}).get("phone") == 2 and analyze.get("mapping", {}).get("email") == 3, analyze.get("mapping"))
check("Импорт: дубликат в предпросмотре найден", any(r.get("duplicates") for r in analyze.get("preview", [])), analyze.get("preview"))
check("Импорт: ошибки валидации в предпросмотре", any(r.get("issues") for r in analyze.get("preview", [])), analyze.get("preview"))

mapping = json.dumps(analyze["mapping"])
ex1 = subprocess.check_output(f'''curl -s {C} {CSRF_H} -X POST "{BASE}/contacts/import/execute" -F "file=@{xlsx_path}" -F 'mapping={mapping}' -F "strategy=SKIP"''', shell=True, text=True)
executed = json.loads(ex1)
check("Импорт: стратегия SKIP (создано 2, дубликат пропущен, 1 ошибка)",
      executed.get("stats", {}).get("created") == 2 and executed.get("stats", {}).get("skipped") == 1 and executed.get("stats", {}).get("errors") == 1,
      executed)

rep = api("GET", f"/contacts/import/{executed.get('importId')}")
check("Отчёт импорта (JSON)", rep.get("stats", {}).get("total") == 4, rep.get("stats"))

csv_import = subprocess.check_output(f'''curl -s {C} {CSRF_H} -X POST "{BASE}/contacts/import/execute" -F "file=@{sys_path}" -F 'mapping={{"lastName":0,"firstName":1,"phone":2,"email":3}}' -F "strategy=UPSERT"''', shell=True, text=True)
executed2 = json.loads(csv_import)
check("Импорт CSV в CP1251", executed2.get("stats", {}).get("created") == 1, executed2)

comp_created = api("GET", f"/companies?q={quote('Медведь')}")
check("Импорт создал компанию из колонки", comp_created.get("total") == 1, comp_created)

# ─── Восстановление ───
dl = api("DELETE", f"/contacts/{c1_id}")
check("Мягкое удаление контакта", dl.get("ok") is True, dl)
tr = api("GET", "/contacts?deleted=true")
check("Корзина содержит удалённый", tr.get("total") == 1, tr)
rs = api("POST", f"/contacts/{c1_id}/restore")
check("Восстановление контакта", rs.get("id") == c1_id, rs)

# ─── Справочники ───
opts = api("GET", "/users/options")
check("Справочник сотрудников", len(opts.get("items", [])) >= 1, opts)
srcs = api("GET", "/lead-sources")
check("Справочник источников", len(srcs.get("items", [])) >= 3, srcs)

print("\n==== Итог: " + str(sum(1 for _, ok, _ in results if ok)) + "/" + str(len(results)) + " прошло ====")

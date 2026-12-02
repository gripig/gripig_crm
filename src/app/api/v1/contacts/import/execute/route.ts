import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { executeImport, parseImportFile, IMPORT_FIELDS, MAX_IMPORT_FILE_BYTES, type ImportFieldKey } from '@/modules/contacts/import'

const strategySchema = z.enum(['SKIP', 'UPDATE', 'UPSERT'])

const mappingSchema = z.record(z.string(), z.coerce.number().int().min(0).max(200)).refine(
  (mapping) => Object.keys(mapping).every((key) => IMPORT_FIELDS.some((f) => f.key === key)),
  { message: 'Маппинг содержит неизвестное поле' },
)

// Шаг 3–4 мастера импорта: повторная передача файла + маппинг + стратегия (ТЗ §6).
// Файл передаётся повторно, поэтому импорт не зависит от временного состояния сервера.
export const POST = defineRoute({ permission: ['contacts', 'import'] }, async ({ session, req }) => {
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    throw errors.badRequest('Ожидается файл и параметры импорта (multipart/form-data)')
  }
  const file = form.get('file')
  if (!(file instanceof File)) throw errors.badRequest('Прикрепите файл Excel или CSV')
  if (file.size > MAX_IMPORT_FILE_BYTES) throw errors.badRequest('Файл больше 10 МБ. Разделите его на части')
  if (file.size === 0) throw errors.badRequest('Файл пустой')

  const name = file.name || 'import.xlsx'
  if (!/\.(xlsx|xls|csv|txt)$/i.test(name)) {
    throw errors.badRequest('Поддерживаются форматы Excel (.xlsx, .xls) и CSV (.csv)')
  }

  const strategyRaw = String(form.get('strategy') ?? '')
  const strategyParsed = strategySchema.safeParse(strategyRaw)
  if (!strategyParsed.success) throw errors.badRequest('Выберите стратегию обработки дублей')
  const strategy = strategyParsed.data

  let mappingRaw: unknown
  try {
    mappingRaw = JSON.parse(String(form.get('mapping') ?? '{}'))
  } catch {
    throw errors.badRequest('Некорректный маппинг столбцов')
  }
  const mappingParsed = mappingSchema.safeParse(mappingRaw)
  if (!mappingParsed.success) {
    throw errors.badRequest('Некорректный маппинг столбцов')
  }
  const mapping = mappingParsed.data as Partial<Record<ImportFieldKey, number>>

  const buffer = Buffer.from(await file.arrayBuffer())
  const parsed = parseImportFile(name, buffer)
  // Проверка выхода индексов за границы столбцов
  for (const [key, index] of Object.entries(mapping)) {
    if (index >= parsed.columns.length) {
      throw errors.badRequest(`Столбец №${index + 1} не существует (поле «${key}»)`)
    }
  }

  return executeImport(session.user, name, parsed, mapping, strategy)
})

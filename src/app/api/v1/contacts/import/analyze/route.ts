import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { analyzeImport, guessMapping, parseImportFile, MAX_IMPORT_FILE_BYTES } from '@/modules/contacts/import'

// Шаг 1–2 мастера импорта: разбор файла, столбцы, автосопоставление и предпросмотр (ТЗ §6)
export const POST = defineRoute({ permission: ['contacts', 'import'] }, async ({ session, req }) => {
  let form: FormData
  try {
    form = await req.formData()
  } catch {
    throw errors.badRequest('Ожидается файл (multipart/form-data)')
  }
  const file = form.get('file')
  if (!(file instanceof File)) throw errors.badRequest('Прикрепите файл Excel или CSV')
  if (file.size > MAX_IMPORT_FILE_BYTES) throw errors.badRequest('Файл больше 10 МБ. Разделите его на части')
  if (file.size === 0) throw errors.badRequest('Файл пустой')

  const name = file.name || 'import.xlsx'
  if (!/\.(xlsx|xls|csv|txt)$/i.test(name)) {
    throw errors.badRequest('Поддерживаются форматы Excel (.xlsx, .xls) и CSV (.csv)')
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const { columns, rows } = parseImportFile(name, buffer)
  const mapping = guessMapping(columns)
  const analysis = await analyzeImport(session.user, { columns, rows }, mapping)
  // Сырые строки предпросмотра: UI пересчитывает их при смене маппинга без повторной загрузки
  return { ...analysis, mapping, fileName: name, rawRows: rows.slice(0, 20) }
})

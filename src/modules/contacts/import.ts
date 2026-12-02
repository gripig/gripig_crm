import * as XLSX from 'xlsx'
import type { ImportStrategy } from '@prisma/client'
import { prisma, org } from '@/lib/db'
import { errors } from '@/lib/errors'
import { AuditAction, writeAudit } from '@/lib/audit'
import { EntityType } from '@prisma/client'
import type { SessionContext } from '@/lib/auth'
import { normalizeEmail, normalizePhone, fullName } from '@/lib/phone'
import { normalizeCompanyName } from '@/modules/companies/service'

type Actor = SessionContext['user']

export const MAX_IMPORT_FILE_BYTES = 10 * 1024 * 1024 // 10 МБ
export const MAX_IMPORT_ROWS = 10000

export const IMPORT_FIELDS: { key: ImportFieldKey; label: string; required?: boolean }[] = [
  { key: 'lastName', label: 'Фамилия' },
  { key: 'firstName', label: 'Имя', required: true },
  { key: 'middleName', label: 'Отчество' },
  { key: 'phone', label: 'Телефон' },
  { key: 'email', label: 'Email' },
  { key: 'companyName', label: 'Компания (название)' },
  { key: 'position', label: 'Должность' },
  { key: 'comment', label: 'Комментарий' },
]

export type ImportFieldKey = 'lastName' | 'firstName' | 'middleName' | 'phone' | 'email' | 'companyName' | 'position' | 'comment'

export const IMPORT_FIELD_LABELS: Record<ImportFieldKey, string> = Object.fromEntries(
  IMPORT_FIELDS.map((f) => [f.key, f.label]),
) as Record<ImportFieldKey, string>

export const STRATEGY_LABELS: Record<ImportStrategy, string> = {
  SKIP: 'Пропускать дубликаты (создавать только новые)',
  UPDATE: 'Обновлять существующие, новые строки пропускаются',
  UPSERT: 'Обновлять существующие и добавлять новые',
}

// ─── Разбор файла ───

export interface ParsedSheet {
  columns: string[]
  rows: string[][]
}

function decodeCsv(buffer: Buffer): string {
  // Excel под Windows часто сохраняет CSV в CP1251 — пробуем UTF-8, при
  // неудаче декодируем как CP1251, чтобы русские буквы не искажались.
  const utf8 = buffer.toString('utf8')
  const bad = (utf8.match(/\uFFFD/g) ?? []).length
  if (bad > 0 || /\bwindows-1251\b/i.test(utf8.slice(0, 2000))) {
    try {
      const decoded = new TextDecoder('windows-1251').decode(buffer)
      return decoded
    } catch {
      return utf8
    }
  }
  return utf8
}

/** Разбор содержимого файла в колонки и строки данных. */
export function parseImportFile(fileName: string, buffer: Buffer): ParsedSheet {
  const lower = fileName.toLowerCase()
  let workbook: XLSX.WorkBook
  if (lower.endsWith('.csv') || lower.endsWith('.txt')) {
    workbook = XLSX.read(decodeCsv(buffer), { type: 'string', raw: false, codepage: 65001 })
  } else {
    workbook = XLSX.read(buffer, { type: 'buffer', codepage: 65001 })
  }
  const sheetName = workbook.SheetNames[0]
  if (!sheetName) throw errors.badRequest('В файле нет листов с данными')
  const sheet = workbook.Sheets[sheetName]
  const matrix: unknown[][] = XLSX.utils.sheet_to_json(sheet, { header: 1, blankrows: false, defval: '' })

  // Строка заголовков — первая строка среди первых 10 с наибольшим числом непустых текстовых ячеек
  let headerIndex = 0
  let bestScore = -1
  for (let i = 0; i < Math.min(10, matrix.length); i++) {
    const row = matrix[i] ?? []
    const score = row.filter((cell) => typeof cell === 'string' && cell.trim()).length
    if (score > bestScore) {
      bestScore = score
      headerIndex = i
    }
  }
  if (bestScore <= 0) throw errors.badRequest('Не удалось найти строку заголовков в файле')

  const headerRow = (matrix[headerIndex] ?? []).map((cell) => String(cell ?? '').trim())
  const columns: string[] = []
  for (const name of headerRow) {
    let candidate = name || 'Без названия'
    let suffix = 2
    while (columns.includes(candidate)) {
      candidate = `${name} (${suffix})`
      suffix++
    }
    columns.push(candidate)
  }

  const rows: string[][] = []
  for (let i = headerIndex + 1; i < matrix.length; i++) {
    const raw = matrix[i] ?? []
    if (raw.every((cell) => cell == null || String(cell).trim() === '')) continue
    const row = columns.map((_, index) => String(raw[index] ?? '').trim())
    rows.push(row)
    if (rows.length >= MAX_IMPORT_ROWS) break
  }

  return { columns, rows }
}

// ─── Сопоставление столбцов с полями CRM ───

const COLUMN_SYNONYMS: Record<ImportFieldKey, RegExp[]> = {
  lastName: [/фамил/i, /last\s*name/i, /surname/i],
  firstName: [/^имя/i, /^name$/i, /first\s*name/i, /given/i],
  middleName: [/отчест/i, /отчество/i, /middle\s*name/i, /patronym/i],
  phone: [/телеф/i, /phone/i, /тел\./i, /мобил/i, /сот/i],
  email: [/e-?mail/i, /почт/i, /имейл/i],
  companyName: [/компан/i, /organi[zs]ation/i, /фирм/i, /company/i],
  position: [/должност/i, /position/i, /роль/i, /title/i],
  comment: [/коммент/i, /примеч/i, /заметк/i, /comment/i, /note/i],
}

export function guessMapping(columns: string[]): Partial<Record<ImportFieldKey, number>> {
  const mapping: Partial<Record<ImportFieldKey, number>> = {}
  const used = new Set<number>()
  // Приоритет: точные ключевые поля (имя, телефон, email) раньше остальных
  for (const field of IMPORT_FIELDS) {
    for (let i = 0; i < columns.length; i++) {
      if (used.has(i)) continue
      if (COLUMN_SYNONYMS[field.key].some((re) => re.test(columns[i]))) {
        mapping[field.key] = i
        used.add(i)
        break
      }
    }
  }
  return mapping
}

// ─── Предварительный просмотр с проверкой данных (ТЗ §6) ───

export interface PreviewRow {
  rowNumber: number
  values: Record<ImportFieldKey, string> | Record<string, string>
  issues: string[]
  duplicates: { id: string; name: string; matchedBy: string }[]
}

function applyMappingToRow(
  row: string[],
  mapping: Partial<Record<ImportFieldKey, number>>,
): Record<string, string> {
  const values: Record<string, string> = {}
  for (const field of IMPORT_FIELDS) {
    const index = mapping[field.key]
    values[field.key] = index !== undefined ? (row[index] ?? '').trim() : ''
  }
  return values
}

export async function analyzeImport(
  actor: Actor,
  parsed: ParsedSheet,
  mapping: Partial<Record<ImportFieldKey, number>>,
): Promise<{ columns: string[]; totalRows: number; preview: PreviewRow[] }> {
  const { columns, rows } = parsed
  if (!rows.length) throw errors.badRequest('В файле нет строк с данными после заголовка')

  const db = org(actor.organizationId)
  const preview: PreviewRow[] = []
  const previewRows = rows.slice(0, 20)
  const cache = new Map<string, { id: string; name: string; matchedBy: string }[]>()

  for (let i = 0; i < previewRows.length; i++) {
    const values = applyMappingToRow(previewRows[i], mapping)
    const issues: string[] = []
    if (!values.firstName) issues.push('Не заполнено имя')
    if (values.phone && !normalizePhone(values.phone)) issues.push('Телефон не распознан')
    if (values.email && !normalizeEmail(values.email)) issues.push('Некорректный email')

    let duplicates: { id: string; name: string; matchedBy: string }[] = []
    const phoneNormalized = normalizePhone(values.phone)
    const emailNormalized = normalizeEmail(values.email)
    const key = `${phoneNormalized ?? ''}|${emailNormalized ?? ''}`
    if (phoneNormalized || emailNormalized) {
      const cached = cache.get(key)
      if (cached) {
        duplicates = cached
      } else {
        const candidates = await db.contact.findMany({
          where: {
            deletedAt: null,
            mergedIntoId: null,
            OR: [
              ...(phoneNormalized ? [{ phoneNormalized }] : []),
              ...(emailNormalized ? [{ emailNormalized }] : []),
            ],
          },
          select: { id: true, firstName: true, lastName: true, phoneNormalized: true, emailNormalized: true },
          take: 3,
        })
        duplicates = candidates.map((c) => ({
          id: c.id,
          name: fullName(c),
          matchedBy: [
            ...(phoneNormalized && c.phoneNormalized === phoneNormalized ? ['телефон'] : []),
            ...(emailNormalized && c.emailNormalized === emailNormalized ? ['email'] : []),
          ].join(', '),
        }))
        cache.set(key, duplicates)
      }
    }

    preview.push({ rowNumber: i + 1, values, issues, duplicates })
  }

  return { columns, totalRows: rows.length, preview }
}

// ─── Выполнение импорта ───

export interface ImportErrorRow {
  rowNumber: number
  message: string
  values: string
}

export interface ImportStats {
  total: number
  created: number
  updated: number
  skipped: number
  errors: number
}

export interface ExecuteResult {
  importId: string
  stats: ImportStats
  errors: ImportErrorRow[]
}

export async function executeImport(
  actor: Actor,
  fileName: string,
  parsed: ParsedSheet,
  mapping: Partial<Record<ImportFieldKey, number>>,
  strategy: ImportStrategy,
): Promise<ExecuteResult> {
  const organizationId = actor.organizationId
  const db = org(organizationId)
  const { rows } = parsed
  if (!rows.length) throw errors.badRequest('В файле нет строк с данными после заголовка')

  const stats: ImportStats = { total: rows.length, created: 0, updated: 0, skipped: 0, errors: 0 }
  const errorRows: ImportErrorRow[] = []

  // Кэш компаний за время импорта: нормализованное название -> id
  const companyCache = new Map<string, string | null>()

  for (let i = 0; i < rows.length; i++) {
    const rowNumber = i + 1
    const values = applyMappingToRow(rows[i], mapping)
    const rowLabel = [values.lastName, values.firstName].filter(Boolean).join(' ') || values.phone || values.email || '—'

    try {
      if (!values.firstName) throw errors.badRequest('Не заполнено имя')
      const phoneNormalized = values.phone ? normalizePhone(values.phone) : null
      if (values.phone && !phoneNormalized) throw errors.badRequest(`Телефон «${values.phone}» не распознан`)
      const emailNormalized = values.email ? normalizeEmail(values.email) : null
      if (values.email && !emailNormalized) throw errors.badRequest(`Email «${values.email}» некорректен`)

      // Поиск существующего контакта: телефон приоритетнее email
      let existing: { id: string } | null = null
      if (phoneNormalized) {
        existing = await db.contact.findFirst({ where: { phoneNormalized, deletedAt: null }, select: { id: true } })
      }
      if (!existing && emailNormalized) {
        existing = await db.contact.findFirst({ where: { emailNormalized, deletedAt: null }, select: { id: true } })
      }

      // Компания: ищем по нормализованному названию, при отсутствии создаём
      let companyId: string | null = null
      const normalizedCompany = normalizeCompanyName(values.companyName)
      if (normalizedCompany) {
        if (companyCache.has(normalizedCompany)) {
          companyId = companyCache.get(normalizedCompany) ?? null
        } else {
          const found = await db.company.findFirst({
            where: { deletedAt: null, name: { contains: normalizedCompany.slice(0, 30), mode: 'insensitive' } },
            select: { id: true, name: true },
          })
          if (found && normalizeCompanyName(found.name) === normalizedCompany) {
            companyId = found.id
          } else {
            const created = await db.company.create({
              data: { organizationId, name: values.companyName, responsibleId: actor.id },
              select: { id: true },
            })
            companyId = created.id
          }
          companyCache.set(normalizedCompany, companyId)
        }
      }

      if (existing && strategy === 'SKIP') {
        stats.skipped++
        continue
      }
      if (!existing && strategy === 'UPDATE') {
        stats.skipped++
        continue
      }

      const rowData = {
        firstName: values.firstName,
        lastName: values.lastName || null,
        middleName: values.middleName || null,
        phone: values.phone || null,
        phoneNormalized,
        email: values.email || null,
        emailNormalized,
        companyId,
        position: values.position || null,
        comment: values.comment || null,
        responsibleId: actor.id,
      }

      if (existing && (strategy === 'UPDATE' || strategy === 'UPSERT')) {
        // Обновляем только непустые значения из файла, существующие данные сохраняются
        const current = await db.contact.findUnique({ where: { id: existing.id }, select: { id: true } })
        if (current) {
          await db.contact.update({
            where: { id: existing.id },
            data: {
              ...(values.firstName ? { firstName: values.firstName } : {}),
              ...(values.lastName ? { lastName: values.lastName } : {}),
              ...(values.middleName ? { middleName: values.middleName } : {}),
              ...(values.phone ? { phone: values.phone, phoneNormalized } : {}),
              ...(values.email ? { email: values.email, emailNormalized } : {}),
              ...(companyId ? { companyId } : {}),
              ...(values.position ? { position: values.position } : {}),
              ...(values.comment ? { comment: values.comment } : {}),
            },
          })
          stats.updated++
          continue
        }
        stats.errors++
        errorRows.push({ rowNumber, message: 'Контакт исчез во время импорта', values: rowLabel })
        continue
      }

      // Создание нового контакта (UPSERT для новых / SKIP-строки без пары)
      try {
        await db.contact.create({ data: { ...rowData, organizationId } })
        stats.created++
      } catch (createError) {
        // Гонка с параллельным созданием: уникальный телефон — фиксируем как дубликат
        const code = (createError as { code?: string }).code
        if (code === 'P2002') {
          if (strategy === 'SKIP') {
            stats.skipped++
          } else {
            stats.errors++
            errorRows.push({ rowNumber, message: 'Дубликат по телефону (создан параллельно)', values: rowLabel })
          }
        } else {
          throw createError
        }
      }
    } catch (rowError) {
      stats.errors++
      const message = rowError instanceof Error ? rowError.message : 'Неизвестная ошибка'
      errorRows.push({ rowNumber, message, values: rowLabel })
    }
  }

  // Контроль целостности: если все строки упали — сообщаем об ошибке файла целиком
  if (stats.errors === stats.total) {
    throw errors.badRequest('Импорт не выполнен: все строки содержат ошибки', errorRows.slice(0, 20) as unknown as { field: string; message: string }[])
  }

  const record = await prisma.contactImport.create({
    data: {
      organizationId,
      userId: actor.id,
      fileName,
      strategy,
      mapping: mapping as object,
      stats: stats as object,
      errors: errorRows.slice(0, 2000) as object,
    },
  })

  await prisma.$transaction(async (tx) => {
    await writeAudit(tx, {
      organizationId,
      actorUserId: actor.id,
      action: AuditAction.IMPORT_EXECUTED,
      entityType: EntityType.CONTACT,
      entityId: record.id,
      newValue: `${fileName}: создано ${stats.created}, обновлено ${stats.updated}, пропущено ${stats.skipped}, ошибок ${stats.errors}`,
    })
  })

  return { importId: record.id, stats, errors: errorRows }
}

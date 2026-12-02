import { NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import { prisma } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { errors } from '@/lib/errors'
import { STRATEGY_LABELS } from '@/modules/contacts/import'

interface ImportErrorRow {
  rowNumber: number
  message: string
  values: string
}

interface ImportStats {
  total: number
  created: number
  updated: number
  skipped: number
  errors: number
}

async function loadImport(organizationId: string, userId: string, isSuperAdmin: boolean, id: string) {
  const record = await prisma.contactImport.findFirst({ where: { id, organizationId } })
  if (!record) throw errors.notFound('Импорт не найден')
  if (record.userId !== userId && !isSuperAdmin) {
    throw errors.forbidden('Просматривать отчёт может только автор импорта')
  }
  return record
}

// Отчёт об импорте: JSON-статистика и список ошибок (ТЗ §6 «Возможность скачать отчёт импорта»)
export const GET = defineRoute({ permission: ['contacts', 'import'] }, async ({ session, params, req, query }) => {
  const record = await loadImport(session.user.organizationId, session.user.id, session.user.isSuperAdmin, params.id)

  const stats = record.stats as unknown as ImportStats
  const errorRows = (record.errors as unknown as ImportErrorRow[]) ?? []
  const mapping = record.mapping as Record<string, number>

  if (query.get('download') === '1') {
    const header = ['Строка', 'ФИО / данные', 'Причина']
    const rows = errorRows.map((e) => [e.rowNumber, e.values, e.message])
    const sheet = XLSX.utils.aoa_to_sheet([header, ...rows])
    sheet['!cols'] = [{ wch: 8 }, { wch: 32 }, { wch: 60 }]
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Ошибки импорта')
    const summary = [
      ['Файл', record.fileName],
      ['Дата', record.createdAt.toISOString().slice(0, 16).replace('T', ' ')],
      ['Стратегия', STRATEGY_LABELS[record.strategy] ?? record.strategy],
      ['Всего строк', stats.total],
      ['Создано', stats.created],
      ['Обновлено', stats.updated],
      ['Пропущено (дубликаты)', stats.skipped],
      ['Ошибок', stats.errors],
    ]
    const summarySheet = XLSX.utils.aoa_to_sheet(summary)
    summarySheet['!cols'] = [{ wch: 24 }, { wch: 60 }]
    XLSX.utils.book_append_sheet(book, summarySheet, 'Итоги', true)
    const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="import-report-${record.id.slice(0, 8)}.xlsx"`,
      },
    })
  }

  return {
    id: record.id,
    fileName: record.fileName,
    strategy: record.strategy,
    strategyLabel: STRATEGY_LABELS[record.strategy] ?? record.strategy,
    mapping,
    stats,
    errors: errorRows,
    createdAt: record.createdAt.toISOString(),
  }
})

import { NextResponse } from 'next/server'
import * as XLSX from 'xlsx'
import { defineRoute } from '@/lib/api'
import { contactsForExport } from '@/modules/contacts/service'
import { fullName } from '@/lib/phone'

// Экспорт контактов в CSV или XLSX (ТЗ §13.3: contacts.export)
export const GET = defineRoute({ permission: ['contacts', 'export'] }, async ({ session, query }) => {
  const format = query.get('format') === 'xlsx' ? 'xlsx' : 'csv'
  const rows = await contactsForExport(session.user, {
    q: query.get('q') ?? undefined,
    companyId: query.get('companyId') ?? undefined,
    responsibleId: query.get('responsibleId') ?? undefined,
    sourceId: query.get('sourceId') ?? undefined,
  })

  const header = ['Фамилия', 'Имя', 'Отчество', 'Телефон', 'Email', 'Компания', 'Должность', 'Источник', 'Ответственный', 'Комментарий', 'Дата создания']
  const data = rows.map((c) => [
    c.lastName ?? '',
    c.firstName,
    c.middleName ?? '',
    c.phone ?? '',
    c.email ?? '',
    c.company?.name ?? '',
    c.position ?? '',
    c.source?.name ?? '',
    fullName(c.responsible),
    c.comment ?? '',
    c.createdAt.toISOString().slice(0, 16).replace('T', ' '),
  ])

  const stamp = new Date().toISOString().slice(0, 10)
  if (format === 'xlsx') {
    const sheet = XLSX.utils.aoa_to_sheet([header, ...data])
    sheet['!cols'] = header.map(() => ({ wch: 18 }))
    const book = XLSX.utils.book_new()
    XLSX.utils.book_append_sheet(book, sheet, 'Контакты')
    const buffer = XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }) as Buffer
    return new NextResponse(new Uint8Array(buffer), {
      headers: {
        'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': `attachment; filename="contacts-${stamp}.xlsx"`,
      },
    })
  }

  // CSV в UTF-8 с BOM и разделителем «;» — открывается в русском Excel без настроек
  const csv = [header, ...data]
    .map((row) => row.map((cell) => {
      const value = String(cell ?? '')
      return /[";\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value
    }).join(';'))
    .join('\r\n')
  return new NextResponse('\uFEFF' + csv, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="contacts-${stamp}.csv"`,
    },
  })
})

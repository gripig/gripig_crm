// Общие типы раздела «Дела и календарь» (ТЗ §11, §12).

export interface ActivityRow {
  id: string
  title: string
  typeId: string
  typeName: string
  description: string | null
  startAt: string
  endAt: string | null
  responsibleId: string
  responsibleName: string
  status: 'PLANNED' | 'IN_PROGRESS' | 'DONE' | 'CANCELED'
  reminderAt: string | null
  completedAt: string | null
  leadId: string | null
  leadTitle: string | null
  dealId: string | null
  dealTitle: string | null
  contactId: string | null
  contactName: string | null
  companyId: string | null
  companyName: string | null
  createdAt: string
  updatedAt: string
  // Серверные вычисляемые поля календаря
  isOverdue?: boolean
  orgDate?: string
  orgTime?: string
}

export interface ActivityTypeRow {
  id: string
  code: string
  name: string
  icon: string | null
}

export interface CalendarDayColumn {
  date: string
  isToday: boolean
  activities: ActivityRow[]
}

export interface CalendarResponse {
  timezone: string
  view: 'day' | 'week' | 'month' | 'list'
  date: string
  days: { date: string }[]
  items: ActivityRow[]
}

export interface CalendarKanbanResponse {
  timezone: string
  columns: CalendarDayColumn[]
}

export const STATUS_LABELS: Record<ActivityRow['status'], string> = {
  PLANNED: 'Запланировано',
  IN_PROGRESS: 'В работе',
  DONE: 'Выполнено',
  CANCELED: 'Отменено',
}

export const STATUS_BADGE: Record<ActivityRow['status'], string> = {
  PLANNED: 'bg-blue-100 text-blue-800',
  IN_PROGRESS: 'bg-amber-100 text-amber-800',
  DONE: 'bg-emerald-100 text-emerald-800',
  CANCELED: 'bg-gray-100 text-gray-600',
}

export const WEEKDAY_LABELS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс']

/** Ключ сегодняшней даты (YYYY-MM-DD) в таймзоне организации. */
export function todayKey(timezone: string): string {
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())
}

/** Название дня недели по ключу даты (YYYY-MM-DD): 0 = Пн. */
export function weekdayIndex(dateKey: string): number {
  const d = new Date(`${dateKey}T12:00:00Z`)
  return (d.getUTCDay() + 6) % 7
}

// Форматирование даты/времени в таймзоне организации (клиентское, Intl)
export function formatOrgDateTime(iso: string, timezone: string): string {
  const date = new Date(iso)
  const datePart = date.toLocaleDateString('ru-RU', {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
  })
  const timePart = date.toLocaleTimeString('ru-RU', {
    timeZone: timezone,
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${datePart} ${timePart}`
}

export function formatOrgDate(iso: string, timezone: string): string {
  return new Date(iso).toLocaleDateString('ru-RU', {
    timeZone: timezone,
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    weekday: 'long',
  })
}

export function formatOrgDateShort(iso: string, timezone: string): string {
  return new Date(iso).toLocaleDateString('ru-RU', {
    timeZone: timezone,
    day: 'numeric',
    month: 'short',
  })
}

/** Значение для datetime-local input в таймзоне организации. */
export function orgToLocalInput(iso: string, timezone: string): string {
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).formatToParts(new Date(iso))
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? '00'
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

/** ISO UTC из значения datetime-local (интерпретируется в таймзоне организации). */
export function localInputToIso(value: string, timezone: string): string {
  // Смещение таймзоны на моменте локального времени
  const guess = new Date(`${value}:00Z`).getTime()
  const offsetMin = tzOffsetFor(timezone, guess)
  return new Date(guess - offsetMin * 60000).toISOString()
}

function tzOffsetFor(timezone: string, asUtc: number): number {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
    const parts = dtf.formatToParts(new Date(asUtc))
    const v: Record<string, string> = {}
    for (const part of parts) if (part.type !== 'literal') v[part.type] = part.value
    const local = Date.UTC(
      Number(v.year),
      Number(v.month) - 1,
      Number(v.day),
      Number(v.hour === '24' ? '0' : v.hour),
      Number(v.minute),
    )
    return (local - asUtc) / 60000
  } catch {
    return 0
  }
}

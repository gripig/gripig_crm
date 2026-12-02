// Работа с часовым поясом организации (ТЗ §12: все даты учитывают часовой пояс организации).

const cache = new Map<string, number>()

/** Смещение часового пояса в минутах (относительно UTC) на указанную дату. */
export function timezoneOffsetMinutes(timezone: string, date: Date): number {
  try {
    const dtf = new Intl.DateTimeFormat('en-US', {
      timeZone: timezone,
      hour12: false,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    })
    const parts = dtf.formatToParts(date)
    const values: Record<string, string> = {}
    for (const part of parts) {
      if (part.type !== 'literal') values[part.type] = part.value
    }
    const asUtc = Date.UTC(
      Number(values.year),
      Number(values.month) - 1,
      Number(values.day),
      Number(values.hour === '24' ? '0' : values.hour),
      Number(values.minute),
      Number(values.second),
    )
    return (asUtc - date.getTime()) / 60000
  } catch {
    return 0
  }
}

/**
 * Локальная дата-строка (YYYY-MM-DD) момента в часовом поясе организации.
 */
export function toOrgDateKey(date: Date, timezone: string): string {
  const offset = timezoneOffsetMinutes(timezone, date)
  const shifted = new Date(date.getTime() + offset * 60000)
  return shifted.toISOString().slice(0, 10)
}

/**
 * Локальное время момента в организации: «HH:mm».
 */
export function toOrgTime(date: Date, timezone: string): string {
  const offset = timezoneOffsetMinutes(timezone, date)
  const shifted = new Date(date.getTime() + offset * 60000)
  return shifted.toISOString().slice(11, 16)
}

/**
 * Границы дня (от/до) календарной даты организации в UTC.
 */
export function orgDayRange(dateKey: string, timezone: string): { from: Date; to: Date } {
  const localMidnight = new Date(`${dateKey}T00:00:00Z`).getTime()
  const offset = timezoneOffsetMinutes(timezone, new Date(`${dateKey}T12:00:00Z`))
  const from = new Date(localMidnight - offset * 60000)
  const to = new Date(from.getTime() + 24 * 60 * 60 * 1000)
  return { from, to }
}

/** Список дат-ключей от start на N дней (YYYY-MM-DD). */
export function dateKeysRange(startKey: string, days: number): string[] {
  const keys: string[] = []
  const start = new Date(`${startKey}T00:00:00Z`)
  for (let i = 0; i < days; i++) {
    const d = new Date(start.getTime() + i * 24 * 60 * 60 * 1000)
    keys.push(d.toISOString().slice(0, 10))
  }
  return keys
}

/** Ключ даты от start со смещением (для навигации календаря). */
export function shiftDateKey(startKey: string, days: number): string {
  const start = new Date(`${startKey}T00:00:00Z`)
  return new Date(start.getTime() + days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
}

/** Сборка даты-времени из ключа дня и локального «HH:mm» в UTC. */
export function combineOrgDateTime(dateKey: string, time: string, timezone: string): Date {
  const localMidnight = new Date(`${dateKey}T00:00:00Z`).getTime()
  const offset = timezoneOffsetMinutes(timezone, new Date(`${dateKey}T12:00:00Z`))
  const [h, m] = time.split(':').map((v) => Number(v) || 0)
  return new Date(localMidnight + h * 3600000 + m * 60000 - offset * 60000)
}

/** Сегодняшний день организации в часовом поясе. */
export function todayKey(timezone: string): string {
  return toOrgDateKey(new Date(), timezone)
}

import { prisma } from './db'
import { toOrgDateKey, toOrgTime } from './timezone'

// ─── Фоновый воркер напоминаний (ТЗ §12): интервал 30 с ───
// Находит дела с наступившим reminderAt и создаёт уведомление ответственному.
// Идемпотентность — флаг reminderSent (миграция stage6); при нескольких запусках
// флаг снимается атомарно (updateMany в транзакции), дублей уведомлений нет.

const INTERVAL_MS = 30_000
// Не напоминать о напоминаниях, наступивших очень давно (первый старт после простоя)
const MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

let timer: ReturnType<typeof setInterval> | null = null
let running = false

async function tick(): Promise<void> {
  if (running) return
  running = true
  try {
    const now = new Date()
    const due = await prisma.activity.findMany({
      where: {
        status: 'PLANNED',
        reminderSent: false,
        reminderAt: { lte: now, gte: new Date(now.getTime() - MAX_AGE_MS) },
      },
      select: {
        id: true,
        organizationId: true,
        title: true,
        startAt: true,
        responsibleId: true,
        organization: { select: { timezone: true } },
      },
      take: 200,
    })

    for (const activity of due) {
      try {
        await prisma.$transaction(async (tx) => {
          const claimed = await tx.activity.updateMany({
            where: { id: activity.id, organizationId: activity.organizationId, reminderSent: false },
            data: { reminderSent: true },
          })
          if (claimed.count === 0) return
          const timezone = activity.organization.timezone || 'UTC'
          await tx.notification.create({
            data: {
              organizationId: activity.organizationId,
              userId: activity.responsibleId,
              type: 'activity_reminder',
              title: `Напоминание: ${activity.title}`,
              body: `Дело запланировано на ${toOrgDateKey(activity.startAt, timezone)} ${toOrgTime(activity.startAt, timezone)}`,
              entityType: 'ACTIVITY',
              entityId: activity.id,
            },
          })
        })
      } catch (error) {
        console.error('[reminder-worker] activity', activity.id, error)
      }
    }
    if (due.length > 0) console.log('[reminder-worker] created', due.length, 'reminder(s)')
  } catch (error) {
    console.error('[reminder-worker] tick failed', error)
  } finally {
    running = false
  }
}

/** Запуск воркера. Повторный вызов не создаёт второй таймер (HMR-безопасность). */
export function startReminderWorker(): void {
  if (timer) return
  const globalRef = globalThis as unknown as { __crmReminderWorkerStarted?: boolean }
  if (globalRef.__crmReminderWorkerStarted) return
  globalRef.__crmReminderWorkerStarted = true
  timer = setInterval(() => void tick(), INTERVAL_MS)
  // первый тик через 5 с после старта сервера
  setTimeout(() => void tick(), 5_000)
  console.log('[reminder-worker] started (interval 30s)')
}

/** Остановка воркера — только для тестов. */
export function stopReminderWorker(): void {
  if (timer) {
    clearInterval(timer)
    timer = null
  }
}

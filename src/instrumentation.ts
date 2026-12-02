// Next.js instrumentation: единая точка старта серверных фоновых процессов.
// Запускается один раз при старте сервера (dev и standalone), не при сборке.

export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  if (process.env.NEXT_PHASE === 'phase-production-build') return

  const { startReminderWorker } = await import('./lib/reminder-worker')
  startReminderWorker()
}

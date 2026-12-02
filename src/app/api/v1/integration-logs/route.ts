import { defineRoute } from '@/lib/api'
import { listIntegrationLogs } from '@/modules/integrations/service'

// Логи интеграций (ТЗ §14) — только чтение
export const GET = defineRoute({ permission: ['settings', 'manage'] }, async ({ session, query }) => {
  const page = Math.max(Number(query.get('page') ?? '1') || 1, 1)
  return listIntegrationLogs(session.user, page)
})

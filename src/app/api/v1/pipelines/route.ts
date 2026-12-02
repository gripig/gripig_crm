import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'

// Список воронок для выбора при конвертации лида и создании сделки (ТЗ §8.4/§9).
// Управление воронками — в маршрутах settings (этап 5), здесь только чтение.
export const GET = defineRoute({ auth: true }, async ({ session }) => {
  const db = org(session.user.organizationId)
  const pipelines = await db.salesPipeline.findMany({
    where: { deletedAt: null },
    orderBy: { sortOrder: 'asc' },
    select: { id: true, name: true, isDefault: true },
  })
  return { items: pipelines }
})

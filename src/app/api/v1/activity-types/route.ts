import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'

// Типы дел (справочник ТЗ §11: звонок, встреча, задача, напоминание, письмо, другое)
export const GET = defineRoute({ auth: true }, async ({ session }) => {
  const db = org(session.user.organizationId)
  const types = await db.activityType.findMany({
    orderBy: { code: 'asc' },
    select: { id: true, name: true, code: true },
  })
  return { items: types }
})

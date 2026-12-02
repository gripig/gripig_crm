import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'

// Справочник источников (используется в формах контактов и лидов, ТЗ §6/§8)
export const GET = defineRoute({ auth: true }, async ({ session }) => {
  const db = org(session.user.organizationId)
  const sources = await db.leadSource.findMany({
    orderBy: { name: 'asc' },
    select: { id: true, name: true, isSystem: true },
  })
  return { items: sources }
})

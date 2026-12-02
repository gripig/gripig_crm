import { z } from 'zod'
import { org } from '@/lib/db'
import { defineRoute } from '@/lib/api'
import { createLossReason, listLossReasons } from '@/modules/deals/pipelines'

// Причины отказа — справочник для закрытия сделок (ТЗ §9)
export const GET = defineRoute({ auth: true }, async ({ session }) => {
  return { items: await listLossReasons(session.user.organizationId) }
})

const createSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название причины').max(200),
})

export const POST = defineRoute({ permission: ['settings', 'manage'], body: createSchema }, async ({ session, body }) => {
  return createLossReason(session.user, body.name)
})

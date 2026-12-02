import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { createPipeline, listPipelines } from '@/modules/deals/pipelines'

// Список воронок с этапами — управление (право settings:manage)
export const GET = defineRoute({ permission: ['settings', 'view'] }, async ({ session }) => {
  return { items: await listPipelines(session.user.organizationId) }
})

const createSchema = z.object({
  name: z.string().trim().min(1, 'Укажите название воронки').max(100),
  isDefault: z.boolean().optional(),
})

export const POST = defineRoute({ permission: ['settings', 'manage'], body: createSchema }, async ({ session, body }) => {
  return createPipeline(session.user, body)
})

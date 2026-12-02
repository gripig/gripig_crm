import { z } from 'zod'
import { defineRoute, paginationSchema } from '@/lib/api'
import { requirePermission } from '@/lib/permissions'
import { createDeal, listDeals } from '@/modules/deals/service'

const createSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название сделки').max(200),
  amount: z.string().trim().max(20).nullish().or(z.literal('')),
  currency: z.string().trim().max(3).optional(),
  contactId: z.string().nullish(),
  companyId: z.string().nullish(),
  pipelineId: z.string().optional(),
  stageId: z.string().optional(),
  sourceId: z.string().nullish(),
  expectedCloseDate: z.string().trim().max(10).nullish().or(z.literal('')),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
})

export const GET = defineRoute({ permission: ['deals', 'view'] }, async ({ session, query }) => {
  const parsed = paginationSchema
    .extend({
      pipelineId: z.string().optional(),
      stageId: z.string().optional(),
      responsibleId: z.string().optional(),
      contactId: z.string().optional(),
      companyId: z.string().optional(),
      closeResult: z.enum(['OPEN', 'WON', 'LOST']).optional(),
      deleted: z.enum(['true', 'false']).optional(),
      sort: z.enum(['createdAt', 'updatedAt', 'title', 'amount']).optional(),
      dir: z.enum(['asc', 'desc']).optional(),
    })
    .parse(Object.fromEntries(query))
  return listDeals(session.user, {
    page: parsed.page,
    pageSize: parsed.pageSize,
    q: parsed.q,
    pipelineId: parsed.pipelineId,
    stageId: parsed.stageId,
    responsibleId: parsed.responsibleId,
    contactId: parsed.contactId,
    companyId: parsed.companyId,
    closeResult: parsed.closeResult,
    deleted: parsed.deleted === 'true',
    sort: parsed.sort,
    dir: parsed.dir,
  })
})

export const POST = defineRoute({ permission: ['deals', 'create'], body: createSchema }, async ({ session, body }) => {
  if (body.responsibleId && body.responsibleId !== session.user.id) {
    await requirePermission(session.user, 'deals', 'reassign')
  }
  return createDeal(session.user, body)
})

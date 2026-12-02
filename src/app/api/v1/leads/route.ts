import { z } from 'zod'
import { defineRoute, paginationSchema } from '@/lib/api'
import { requirePermission } from '@/lib/permissions'
import { createLead, listLeads } from '@/modules/leads/service'

const createSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название лида').max(200),
  clientName: z.string().trim().max(200).nullish(),
  phone: z.string().trim().max(50).nullish().or(z.literal('')),
  email: z.string().trim().max(200).nullish().or(z.literal('')),
  companyName: z.string().trim().max(200).nullish().or(z.literal('')),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
  sourceId: z.string().nullish(),
  statusId: z.string().optional(),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
})

export const GET = defineRoute({ permission: ['leads', 'view'] }, async ({ session, query }) => {
  const parsed = paginationSchema
    .extend({
      statusId: z.string().optional(),
      responsibleId: z.string().optional(),
      sourceId: z.string().optional(),
      deleted: z.enum(['true', 'false']).optional(),
      sort: z.enum(['createdAt', 'updatedAt', 'title']).optional(),
      dir: z.enum(['asc', 'desc']).optional(),
    })
    .parse(Object.fromEntries(query))
  return listLeads(session.user, {
    page: parsed.page,
    pageSize: parsed.pageSize,
    q: parsed.q,
    statusId: parsed.statusId,
    responsibleId: parsed.responsibleId,
    sourceId: parsed.sourceId,
    deleted: parsed.deleted === 'true',
    sort: parsed.sort,
    dir: parsed.dir,
  })
})

export const POST = defineRoute({ permission: ['leads', 'create'], body: createSchema }, async ({ session, body }) => {
  if (body.responsibleId && body.responsibleId !== session.user.id) {
    await requirePermission(session.user, 'leads', 'reassign')
  }
  return createLead(session.user, body)
})

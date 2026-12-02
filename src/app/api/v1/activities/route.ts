import { z } from 'zod'
import { defineRoute, paginationSchema } from '@/lib/api'
import { requirePermission } from '@/lib/permissions'
import { createActivity, listActivities } from '@/modules/activities/service'

const entityLink = z.string().nullish()

const createSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название дела').max(200),
  typeId: z.string().min(1, 'Укажите тип дела'),
  description: z.string().trim().max(2000).nullish().or(z.literal('')),
  startAt: z.string().min(1, 'Укажите дату и время начала'),
  endAt: z.string().nullish().or(z.literal('')),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
  reminderAt: z.string().nullish().or(z.literal('')),
  leadId: entityLink,
  dealId: entityLink,
  contactId: entityLink,
  companyId: entityLink,
})

export const GET = defineRoute({ permission: ['calendar', 'view'] }, async ({ session, query }) => {
  const parsed = paginationSchema
    .extend({
      status: z.enum(['PLANNED', 'IN_PROGRESS', 'DONE', 'CANCELED', 'OVERDUE']).optional(),
      responsibleId: z.string().optional(),
      typeId: z.string().optional(),
      leadId: z.string().optional(),
      dealId: z.string().optional(),
      contactId: z.string().optional(),
      companyId: z.string().optional(),
    })
    .parse(Object.fromEntries(query))
  return listActivities(session.user, {
    page: parsed.page,
    pageSize: parsed.pageSize,
    q: parsed.q,
    status: parsed.status as never,
    responsibleId: parsed.responsibleId,
    typeId: parsed.typeId,
    leadId: parsed.leadId,
    dealId: parsed.dealId,
    contactId: parsed.contactId,
    companyId: parsed.companyId,
  })
})

export const POST = defineRoute({ permission: ['activities', 'create'], body: createSchema }, async ({ session, body }) => {
  if (body.responsibleId && body.responsibleId !== session.user.id) {
    await requirePermission(session.user, 'activities', 'reassign')
  }
  return createActivity(session.user, {
    title: body.title,
    typeId: body.typeId,
    description: body.description || null,
    startAt: body.startAt,
    endAt: body.endAt || null,
    responsibleId: body.responsibleId,
    reminderAt: body.reminderAt || null,
    leadId: body.leadId || null,
    dealId: body.dealId || null,
    contactId: body.contactId || null,
    companyId: body.companyId || null,
  })
})

import { z } from 'zod'
import { defineRoute, paginationSchema } from '@/lib/api'
import { requirePermission } from '@/lib/permissions'
import { createContact, listContacts } from '@/modules/contacts/service'

const createSchema = z.object({
  firstName: z.string().trim().min(1, 'Укажите имя').max(100),
  lastName: z.string().trim().max(100).nullish(),
  middleName: z.string().trim().max(100).nullish(),
  phone: z.string().trim().max(50).nullish().or(z.literal('')),
  email: z.string().trim().max(200).nullish().or(z.literal('')),
  companyId: z.string().nullish(),
  position: z.string().trim().max(200).nullish().or(z.literal('')),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
  sourceId: z.string().nullish(),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
})

export const GET = defineRoute({ permission: ['contacts', 'view'] }, async ({ session, query }) => {
  const parsed = paginationSchema
    .extend({
      companyId: z.string().optional(),
      responsibleId: z.string().optional(),
      sourceId: z.string().optional(),
      deleted: z.enum(['true', 'false']).optional(),
      sort: z.enum(['name', 'createdAt', 'updatedAt']).optional(),
      dir: z.enum(['asc', 'desc']).optional(),
    })
    .parse(Object.fromEntries(query))
  return listContacts(session.user, {
    page: parsed.page,
    pageSize: parsed.pageSize,
    q: parsed.q,
    companyId: parsed.companyId,
    responsibleId: parsed.responsibleId,
    sourceId: parsed.sourceId,
    deleted: parsed.deleted === 'true',
    sort: parsed.sort,
    dir: parsed.dir,
  })
})

export const POST = defineRoute({ permission: ['contacts', 'create'], body: createSchema }, async ({ session, body }) => {
  // Назначение ответственного, отличного от себя, требует права reassign (ТЗ §13.3)
  if (body.responsibleId && body.responsibleId !== session.user.id) {
    await requirePermission(session.user, 'contacts', 'reassign')
  }
  return createContact(session.user, body)
})

import { z } from 'zod'
import { defineRoute, paginationSchema } from '@/lib/api'
import { requirePermission } from '@/lib/permissions'
import { createCompany, listCompanies } from '@/modules/companies/service'

const createSchema = z.object({
  name: z.string().trim().min(2, 'Укажите название компании (минимум 2 символа)').max(200),
  inn: z.string().trim().max(12).nullish(),
  phone: z.string().trim().max(50).nullish(),
  email: z.string().trim().email('Некорректный email').max(200).nullish().or(z.literal('')),
  website: z.string().trim().max(200).nullish().or(z.literal('')),
  legalAddress: z.string().trim().max(500).nullish().or(z.literal('')),
  physicalAddress: z.string().trim().max(500).nullish().or(z.literal('')),
  comment: z.string().trim().max(2000).nullish().or(z.literal('')),
  responsibleId: z.string().uuid('Некорректный ответственный').optional(),
})

export const GET = defineRoute({ permission: ['companies', 'view'] }, async ({ session, query }) => {
  const parsed = paginationSchema
    .extend({
      responsibleId: z.string().optional(),
      deleted: z.enum(['true', 'false']).optional(),
      sort: z.enum(['name', 'createdAt', 'updatedAt']).optional(),
      dir: z.enum(['asc', 'desc']).optional(),
    })
    .parse(Object.fromEntries(query))
  return listCompanies(session.user, {
    page: parsed.page,
    pageSize: parsed.pageSize,
    q: parsed.q,
    responsibleId: parsed.responsibleId,
    deleted: parsed.deleted === 'true',
    sort: parsed.sort,
    dir: parsed.dir,
  })
})

export const POST = defineRoute(
  {
    permission: ['companies', 'create'],
    body: createSchema,
  },
  async ({ session, body }) => {
    // Назначение ответственного, отличного от себя, требует права reassign (ТЗ §13.3)
    if (body.responsibleId && body.responsibleId !== session.user.id) {
      await requirePermission(session.user, 'companies', 'reassign')
    }
    return createCompany(session.user, body)
  },
)

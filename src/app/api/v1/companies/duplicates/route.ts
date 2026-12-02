import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { findCompanyDuplicates } from '@/modules/companies/service'

const querySchema = z.object({
  name: z.string().max(200).optional(),
  inn: z.string().max(12).optional(),
  excludeId: z.string().optional(),
})

// Защита от случайного создания дублирующихся компаний (ТЗ §7)
export const GET = defineRoute({ permission: ['companies', 'view'] }, async ({ session, query }) => {
  const parsed = querySchema.parse(Object.fromEntries(query))
  const duplicates = await findCompanyDuplicates(
    session.user.organizationId,
    { name: parsed.name, inn: parsed.inn },
    parsed.excludeId,
  )
  return { duplicates }
})

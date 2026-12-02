import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { findContactDuplicates } from '@/modules/contacts/service'

const querySchema = z.object({
  phone: z.string().max(50).optional(),
  email: z.string().max(200).optional(),
  firstName: z.string().max(100).optional(),
  lastName: z.string().max(100).optional(),
  excludeId: z.string().optional(),
})

// Предупреждение о возможных дубликатах перед созданием/редактированием (ТЗ §6)
export const GET = defineRoute({ permission: ['contacts', 'view'] }, async ({ session, query }) => {
  const parsed = querySchema.parse(Object.fromEntries(query))
  const duplicates = await findContactDuplicates(
    session.user.organizationId,
    { phone: parsed.phone, email: parsed.email, firstName: parsed.firstName, lastName: parsed.lastName },
    parsed.excludeId,
  )
  return { duplicates }
})

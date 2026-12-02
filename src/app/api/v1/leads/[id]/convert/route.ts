import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { convertLead } from '@/modules/leads/service'

const convertSchema = z.object({
  dealTitle: z.string().trim().max(200).optional(),
  amount: z.string().trim().max(20).nullish().or(z.literal('')),
  pipelineId: z.string().optional(),
  stageId: z.string().optional(),
  contactName: z.string().trim().max(200).nullish().or(z.literal('')),
  companyName: z.string().trim().max(200).nullish().or(z.literal('')),
})

// Атомарная конвертация лида в сделку (ТЗ §8.4): право leads:update
export const POST = defineRoute({ permission: ['leads', 'update'], body: convertSchema }, async ({ session, params, body, scope }) => {
  return convertLead(session.user, scope, params.id, body)
})

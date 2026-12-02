import { z } from 'zod'
import { defineRoute } from '@/lib/api'
import { deleteComment, updateComment } from '@/modules/comments/service'

const updateSchema = z.object({
  body: z.string().trim().min(1, 'Введите текст комментария').max(5000),
})

export const PATCH = defineRoute({ auth: true, body: updateSchema }, async ({ session, params, body }) => {
  const comment = await updateComment(session.user, params.id, body.body)
  return { comment }
})

export const DELETE = defineRoute({ auth: true }, async ({ session, params }) => {
  await deleteComment(session.user, params.id)
  return { ok: true }
})

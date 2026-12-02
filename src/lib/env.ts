import { z } from 'zod'

// Server-side environment validation. Loaded once at module import.
const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL не задан'),
  SESSION_SECRET: z.string().min(16, 'SESSION_SECRET слишком короткий (минимум 16 символов)'),
  SUPERADMIN_EMAIL: z.string().optional(),
  SUPERADMIN_PASSWORD: z.string().optional(),
})

const parsed = envSchema.safeParse(process.env)
if (!parsed.success) {
  const messages = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')
  throw new Error(`Некорректное окружение: ${messages}`)
}

export const env = parsed.data

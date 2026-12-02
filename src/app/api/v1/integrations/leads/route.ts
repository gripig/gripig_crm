import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { errors, ApiError } from '@/lib/errors'
import { isPayloadTooLarge, processIntegrationLead } from '@/modules/integrations/service'
import { sha256 } from '@/lib/auth'

// ─── Публичный эндпоинт приёма лидов с внешних сайтов (ТЗ §14) ───
// POST /api/v1/integrations/leads
// Authorization: Bearer ck_<ключ>; Idempotency-Key: <опционально>
// Порядок обработки: ключ → rate-limit → валидация → идемпотентность → дедупликация → создание → распределение → лог → ответ.

const payloadSchema = z.object({
  name: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().max(200).optional(),
  company: z.string().trim().max(200).optional(),
  message: z.string().trim().max(2000).optional(),
  source: z.string().trim().max(100).optional(),
})

function clientIp(req: NextRequest): string | null {
  const forwarded = req.headers.get('x-forwarded-for')
  if (forwarded) return forwarded.split(',')[0].trim()
  return req.headers.get('x-real-ip') ?? null
}

export async function POST(req: NextRequest): Promise<NextResponse> {
  try {
    const authHeader = req.headers.get('authorization') ?? ''
    const match = /^Bearer\s+(ck_[a-f0-9]+)$/i.exec(authHeader.trim())
    if (!match) {
      throw new ApiError(401, 'UNAUTHORIZED', 'Неверный формат ключа. Заголовок Authorization: Bearer ck_<ключ>')
    }
    const keyHash = sha256(match[1])

    const rawLength = Number(req.headers.get('content-length') ?? '0')
    if (rawLength > 16 * 1024) {
      throw errors.badRequest('Тело запроса превышает 16 КБ')
    }
    const text = await req.text()
    if (isPayloadTooLarge(text.length)) {
      throw errors.badRequest('Тело запроса превышает 16 КБ')
    }
    let raw: unknown = {}
    if (text) {
      try {
        raw = JSON.parse(text)
      } catch {
        throw errors.badRequest('Некорректный JSON в запросе')
      }
    }
    const parsed = payloadSchema.safeParse(raw)
    if (!parsed.success) {
      throw errors.badRequest(
        'Проверьте правильность полей',
        parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
      )
    }

    const idempotencyKey = req.headers.get('idempotency-key')?.trim().slice(0, 100) || null

    const outcome = await processIntegrationLead({
      apiKeyHash: keyHash,
      ip: clientIp(req),
      payload: parsed.data,
      idempotencyKey,
    })

    if ('error' in outcome) {
      if (outcome.error === 'KEY_INVALID') {
        throw new ApiError(401, 'UNAUTHORIZED', 'Недействительный или отозванный API-ключ')
      }
      if (outcome.error === 'RATE_LIMITED') {
        throw new ApiError(429, 'RATE_LIMITED', 'Превышен лимит запросов по ключу')
      }
      throw errors.badRequest('Проверьте правильность полей', outcome.details)
    }

    return NextResponse.json(outcome.result, { status: outcome.statusCode })
  } catch (error) {
    // Публичный эндпоинт использует тот же формат ошибок, что и весь API
    if (error instanceof ApiError) {
      return NextResponse.json(
        { error: { code: error.code, message: error.message, details: error.details } },
        { status: error.status },
      )
    }
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Проверьте правильность полей' } },
        { status: 400 },
      )
    }
    console.error('[integrations]', error)
    return NextResponse.json({ error: { code: 'INTERNAL', message: 'Внутренняя ошибка сервера' } }, { status: 500 })
  }
}

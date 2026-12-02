import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import type { Scope } from '@prisma/client'
import { ApiError, errors } from './errors'
import { ensureCsrf, renewSessionCookie, resolveSession, verifyCsrf, type SessionContext } from './auth'
import { requirePermission, type ActionCode, type ModuleCode } from './permissions'

export interface RouteContext<B, P extends Record<string, string> = Record<string, string>> {
  req: NextRequest
  session: SessionContext
  params: P
  body: B
  query: URLSearchParams
  /** Data scope for the module when `permission` was checked (null = unrestricted/superadmin) */
  scope: Scope | null
}

interface RouteOptions<B> {
  /** false = public endpoint (login, integrations) */
  auth?: boolean
  /** [module, action] — checked on the server for every request (ТЗ §13.6) */
  permission?: [ModuleCode, ActionCode]
  body?: z.ZodType<B>
}

const MUTATIONS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export function errorResponse(error: unknown): NextResponse {
  if (error instanceof ApiError) {
    return NextResponse.json(
      { error: { code: error.code, message: error.message, details: error.details } },
      { status: error.status },
    )
  }
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      {
        error: {
          code: 'VALIDATION_ERROR',
          message: 'Проверьте правильность заполнения полей',
          details: error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
        },
      },
      { status: 400 },
    )
  }
  const prismaCode = (error as { code?: string } | null)?.code
  if (prismaCode === 'P2002') {
    return NextResponse.json({ error: { code: 'CONFLICT', message: 'Запись с такими данными уже существует' } }, { status: 409 })
  }
  if (prismaCode === 'P2025') {
    return NextResponse.json({ error: { code: 'NOT_FOUND', message: 'Запись не найдена' } }, { status: 404 })
  }
  if (prismaCode === 'P2003') {
    return NextResponse.json({ error: { code: 'CONFLICT', message: 'Связанная запись не найдена' } }, { status: 409 })
  }
  console.error('[api]', error)
  return NextResponse.json({ error: { code: 'INTERNAL', message: 'Внутренняя ошибка сервера' } }, { status: 500 })
}

export function defineRoute<B = undefined>(
  options: RouteOptions<B>,
  handler: (ctx: RouteContext<B>) => Promise<unknown>,
) {
  return async (
    req: NextRequest,
    routeContext?: { params?: Promise<Record<string, string>> },
  ): Promise<NextResponse> => {
    try {
      const session = await resolveSession(req)
      const isMutation = MUTATIONS.has(req.method)
      if (session && isMutation) verifyCsrf(req)
      if (options.auth !== false && !session) throw errors.unauthorized()

      let scope: Scope | null = null
      if (options.permission && session) {
        scope = await requirePermission(session.user, options.permission[0], options.permission[1])
      }

      const params = ((routeContext?.params ? await routeContext.params : {}) ?? {}) as Record<string, string>

      let body: B | undefined
      if (options.body) {
        const text = await req.text().catch(() => '')
        let raw: unknown = {}
        if (text) {
          try {
            raw = JSON.parse(text)
          } catch {
            throw errors.badRequest('Некорректный JSON в запросе')
          }
        }
        const parsed = options.body.safeParse(raw)
        if (!parsed.success) {
          throw errors.badRequest(
            'Проверьте правильность заполнения полей',
            parsed.error.issues.map((i) => ({ field: i.path.join('.'), message: i.message })),
          )
        }
        body = parsed.data
      }

      const result = await handler({
        req,
        session: session as SessionContext,
        params,
        body: body as B,
        query: req.nextUrl.searchParams,
        scope,
      })

      // Бинарные ответы (экспорт файлов) возвращаются как готовый NextResponse
      if (result instanceof NextResponse) {
        if (session) {
          renewSessionCookie(result, req, session)
          ensureCsrf(result, req)
        }
        return result
      }

      const response = NextResponse.json(result ?? { ok: true })
      if (session) {
        renewSessionCookie(response, req, session)
        ensureCsrf(response, req)
      }
      return response
    } catch (error) {
      return errorResponse(error)
    }
  }
}

// ─── Общие схемы ───

export const paginationSchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  q: z.string().trim().max(200).optional(),
})

export const passwordSchema = z.string().min(8, 'Пароль должен быть не короче 8 символов').max(128)

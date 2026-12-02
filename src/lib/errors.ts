// Typed API errors with Russian user-facing messages.

export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: unknown,
  ) {
    super(message)
    this.name = 'ApiError'
  }
}

export const errors = {
  badRequest: (message = 'Некорректный запрос', details?: unknown) =>
    new ApiError(400, 'VALIDATION_ERROR', message, details),
  unauthorized: (message = 'Требуется вход в систему') => new ApiError(401, 'UNAUTHORIZED', message),
  forbidden: (message = 'Недостаточно прав для этого действия') => new ApiError(403, 'FORBIDDEN', message),
  notFound: (message = 'Запись не найдена') => new ApiError(404, 'NOT_FOUND', message),
  conflict: (message = 'Конфликт данных', details?: unknown) => new ApiError(409, 'CONFLICT', message, details),
  rateLimited: (message = 'Слишком много попыток. Попробуйте позже') => new ApiError(429, 'RATE_LIMITED', message),
  internal: (message = 'Внутренняя ошибка сервера') => new ApiError(500, 'INTERNAL', message),
}

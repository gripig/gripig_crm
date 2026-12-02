'use client'

// Клиент REST API: CSRF-заголовок, единый формат ошибок, русские сообщения.

export class ApiClientError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public details?: { field: string; message: string }[],
  ) {
    super(message)
    this.name = 'ApiClientError'
  }
}

function getCookie(name: string): string | null {
  if (typeof document === 'undefined') return null
  const match = document.cookie.match(new RegExp('(^|;\\s*)' + name + '=([^;]*)'))
  return match ? decodeURIComponent(match[2]) : null
}

export interface ApiOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  body?: unknown
  /** Передать body как есть (multipart/form-data) вместо JSON.stringify */
  rawBody?: boolean
  query?: Record<string, string | number | undefined | null>
}

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const url = new URL('/api/v1' + path, window.location.origin)
  if (options.query) {
    for (const [key, value] of Object.entries(options.query)) {
      if (value !== undefined && value !== null && value !== '') url.searchParams.set(key, String(value))
    }
  }
  const method = options.method ?? 'GET'
  const headers: Record<string, string> = {}
  if (options.body !== undefined && !options.rawBody) headers['Content-Type'] = 'application/json'
  const csrf = getCookie('crm_csrf')
  if (csrf && method !== 'GET') headers['X-CSRF-Token'] = csrf

  const response = await fetch(url.toString(), {
    method,
    headers,
    body: options.body === undefined
      ? undefined
      : options.rawBody
        ? (options.body as FormData)
        : JSON.stringify(options.body),
    credentials: 'same-origin',
  })

  if (!response.ok) {
    let message = 'Ошибка запроса'
    let code = 'UNKNOWN'
    let details: { field: string; message: string }[] | undefined
    try {
      const payload = (await response.json()) as { error?: { code?: string; message?: string; details?: { field: string; message: string }[] } }
      if (payload?.error) {
        message = payload.error.message ?? message
        code = payload.error.code ?? code
        details = payload.error.details
      }
    } catch {
      // empty body
    }
    throw new ApiClientError(response.status, code, message, details)
  }

  if (response.status === 204) return undefined as T
  const text = await response.text()
  return text ? (JSON.parse(text) as T) : (undefined as T)
}

'use client'

// Swagger UI — страница /api-docs (карта API, раздел 9). Спецификация — /api/v1/openapi.json.

import { useEffect, useState } from 'react'
import { ExternalLink } from 'lucide-react'

export default function ApiDocsPage() {
  const [loaded, setLoaded] = useState(false)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    // Загрузка Swagger UI через CDN; при отсутствии сети показываем fallback со ссылкой на спецификацию
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = 'https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui.css'
    document.head.appendChild(link)

    const script = document.createElement('script')
    script.src = 'https://unpkg.com/swagger-ui-dist@5.17.14/swagger-ui-bundle.js'
    script.crossOrigin = 'anonymous'
    script.onload = () => {
      const windowRef = window as unknown as { SwaggerUIBundle?: (options: Record<string, unknown>) => void }
      if (windowRef.SwaggerUIBundle) {
        windowRef.SwaggerUIBundle({
          url: '/api/v1/openapi.json',
          dom_id: '#swagger-ui',
          deepLinking: true,
          tryItOutEnabled: true,
          docExpansion: 'none',
        })
        setLoaded(true)
      }
    }
    script.onerror = () => setFailed(true)
    document.body.appendChild(script)
    const timer = setTimeout(() => {
      if (!loaded) setFailed(true)
    }, 8000)
    return () => clearTimeout(timer)
  }, [])

  return (
    <div className="min-h-screen bg-white">
      <header className="border-b px-6 py-3 flex items-center justify-between">
        <div>
          <div className="font-semibold">CRM REST API — документация</div>
          <div className="text-xs text-muted-foreground">OpenAPI 3.1 · /api/v1</div>
        </div>
        <a
          href="/api/v1/openapi.json"
          className="text-sm flex items-center gap-1 text-muted-foreground hover:text-foreground"
          target="_blank"
          rel="noreferrer"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          Спецификация (JSON)
        </a>
      </header>
      {failed && (
        <div className="max-w-3xl mx-auto mt-10 rounded-lg border p-6 text-sm space-y-3">
          <p className="font-medium">Swagger UI недоступен (нет доступа к CDN)</p>
          <p className="text-muted-foreground">
            Полная спецификация доступна по адресу <code className="font-mono">/api/v1/openapi.json</code> — её можно
            открыть в любом OpenAPI-редакторе или импортировать в Postman.
          </p>
        </div>
      )}
      <div id="swagger-ui" className={loaded ? '' : 'hidden'} />
    </div>
  )
}

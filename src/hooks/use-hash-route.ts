'use client'

import { useCallback, useEffect, useState } from 'react'

function currentPath(): string {
  const hash = window.location.hash.replace(/^#/, '')
  return hash || '/'
}

/** Простой hash-роутер: навигация не перезагружает страницу и работает в превью-среде. */
export function useHashRoute(): { path: string; parts: string[]; navigate: (to: string) => void } {
  const [path, setPath] = useState('/')

  useEffect(() => {
    const update = () => setPath(currentPath())
    update()
    window.addEventListener('hashchange', update)
    return () => window.removeEventListener('hashchange', update)
  }, [])

  const navigate = useCallback((to: string) => {
    const target = to.startsWith('/') ? to : '/' + to
    if (currentPath() === target) return
    window.location.hash = '#' + target
    window.scrollTo({ top: 0 })
  }, [])

  const parts = path.split('/').filter(Boolean)
  return { path, parts, navigate }
}

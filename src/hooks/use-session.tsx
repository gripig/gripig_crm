'use client'

import { createContext, useContext } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api-client'

export interface SessionUser {
  id: string
  email: string
  firstName: string
  lastName: string | null
  middleName?: string | null
  phone?: string | null
  isActive: boolean
  isSuperAdmin: boolean
  mustChangePassword: boolean
  departmentId?: string | null
  departmentName?: string | null
  roles: { id: string; name: string }[]
  lastLoginAt?: string | null
  createdAt: string
}

export interface MeResponse {
  user: SessionUser
  organization: {
    id: string
    name: string
    timezone: string
    currencyDefault: string
    leadDistributionMode: string
  }
  /** Карта прав для видимости интерфейса: `${module}:${action}` -> область видимости */
  grants: Record<string, string | true>
}

interface SessionState {
  data: MeResponse | undefined
  isLoading: boolean
  isError: boolean
  refetch: () => void
}

const SessionContext = createContext<SessionState>({
  data: undefined,
  isLoading: true,
  isError: false,
  refetch: () => {},
})

export function SessionProvider({ children }: { children: React.ReactNode }) {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ['me'],
    queryFn: () => api<MeResponse>('/auth/me'),
    retry: false,
    staleTime: 60_000,
  })

  return (
    <SessionContext.Provider value={{ data, isLoading, isError, refetch: () => void refetch() }}>
      {children}
    </SessionContext.Provider>
  )
}

export function useSession(): SessionState {
  return useContext(SessionContext)
}

/** Проверка права для видимости интерфейса. Реальная проверка — всегда на сервере. */
export function useHasPerm() {
  const { data } = useSession()
  return (module: string, action: string): boolean => {
    const grants = data?.grants
    if (!grants) return false
    if (grants['__superadmin'] === true) return true
    return grants[`${module}:${action}`] !== undefined
  }
}

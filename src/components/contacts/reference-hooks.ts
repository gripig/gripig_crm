'use client'

// Справочные данные для форм CRM: сотрудники, источники, компании.

import { useQuery } from '@tanstack/react-query'
import { api } from '@/lib/api-client'

export interface UserOption {
  id: string
  name: string
  email: string
  departmentId: string | null
}

export function useUserOptions() {
  return useQuery({
    queryKey: ['user-options'],
    queryFn: () => api<{ items: UserOption[] }>('/users/options'),
    staleTime: 5 * 60_000,
  })
}

export interface SourceOption {
  id: string
  name: string
  isSystem: boolean
}

export function useSourceOptions() {
  return useQuery({
    queryKey: ['lead-sources'],
    queryFn: () => api<{ items: SourceOption[] }>('/lead-sources'),
    staleTime: 5 * 60_000,
  })
}

export interface CompanyOption {
  id: string
  name: string
}

export function useCompanyOptions(search: string, enabled = true) {
  return useQuery({
    queryKey: ['company-options', search],
    queryFn: () =>
      api<{ items: CompanyOption[] }>('/companies', {
        query: { pageSize: 50, q: search || undefined, sort: 'name', dir: 'asc' },
      }),
    enabled,
    staleTime: 60_000,
    select: (data) => data.items,
  })
}

'use client'

import { Fragment, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ScrollArea } from '@/components/ui/scroll-area'
import { api, ApiClientError } from '@/lib/api-client'
import type { UserRow } from '@/components/settings/users-view'

interface CatalogModule {
  module: string
  label: string
  actions: { code: string; label: string }[]
}

interface Override {
  module: string
  action: string
  state: 'ALLOW' | 'DENY'
  scope: 'ALL' | 'DEPARTMENT' | 'OWN' | null
}

/** Три состояния индивидуального разрешения (ТЗ §13.5): наследуется / разрешено / запрещено */
type State = '' | 'ALLOW' | 'DENY'

type OverridesMap = Record<string, { state: State; scope: Override['scope'] }>

export function UserPermissionsDialog({
  user,
  onOpenChange,
}: {
  user: UserRow | null
  onOpenChange: (open: boolean) => void
}) {
  const catalogQuery = useQuery({
    queryKey: ['permissions-catalog'],
    queryFn: () => api<{ modules: CatalogModule[] }>('/permissions/catalog'),
    enabled: !!user,
  })

  const detailQuery = useQuery({
    queryKey: ['user-detail', user?.id],
    queryFn: () => api<{ user: UserRow; permissionOverrides: Override[] }>(`/users/${user!.id}`),
    enabled: !!user,
  })

  return (
    <Dialog open={!!user} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-3xl max-h-[90vh] flex flex-col">
        <DialogHeader>
          <DialogTitle>Индивидуальные права</DialogTitle>
          <DialogDescription>
            {user && `${[user.lastName, user.firstName].filter(Boolean).join(' ')} · ${user.email}`}
            {' — '}явные разрешения дополняют или ограничивают права роли. Запрет имеет приоритет над разрешением роли.
          </DialogDescription>
        </DialogHeader>

        {detailQuery.isLoading && <p className="text-sm text-muted-foreground py-6 text-center">Загрузка…</p>}
        {user && detailQuery.data && catalogQuery.data && (
          <PermissionsEditor
            key={user.id}
            userId={user.id}
            modules={catalogQuery.data.modules}
            initial={detailQuery.data.permissionOverrides}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function PermissionsEditor({
  userId,
  modules,
  initial,
  onClose,
}: {
  userId: string
  modules: CatalogModule[]
  initial: Override[]
  onClose: () => void
}) {
  const queryClient = useQueryClient()
  const [overrides, setOverrides] = useState<OverridesMap>(() => {
    const map: OverridesMap = {}
    for (const override of initial) {
      map[`${override.module}:${override.action}`] = { state: override.state, scope: override.scope }
    }
    return map
  })
  const [error, setError] = useState<string | null>(null)

  const saveMutation = useMutation({
    mutationFn: () => {
      const list: Override[] = Object.entries(overrides)
        .filter(([, value]) => value.state !== '')
        .map(([key, value]) => {
          const [module, action] = key.split(':')
          return {
            module,
            action,
            state: value.state as 'ALLOW' | 'DENY',
            scope: value.state === 'ALLOW' ? value.scope ?? null : null,
          }
        })
      return api(`/users/${userId}/permissions`, { method: 'PUT', body: { overrides: list } })
    },
    onSuccess: () => {
      toast.success('Индивидуальные права сохранены и применены немедленно')
      queryClient.invalidateQueries({ queryKey: ['users'] })
      queryClient.invalidateQueries({ queryKey: ['user-detail', userId] })
      onClose()
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Не удалось сохранить права'),
  })

  function set(key: string, state: State, scope?: Override['scope']) {
    setOverrides((prev) => ({
      ...prev,
      [key]: { state, scope: scope ?? prev[key]?.scope ?? null },
    }))
  }

  return (
    <>
      <div className="flex-1 min-h-0">
        <ScrollArea className="h-[55vh] rounded-md border">
          <table className="w-full text-sm">
            <tbody>
              {modules.map((moduleRow) => (
                <Fragment key={moduleRow.module}>
                  <tr className="bg-muted/50">
                    <td colSpan={2} className="px-3 py-2 font-medium">
                      {moduleRow.label}
                    </td>
                  </tr>
                  {moduleRow.actions.map((action) => {
                    const key = `${moduleRow.module}:${action.code}`
                    const current = overrides[key] ?? { state: '' as State, scope: null as Override['scope'] }
                    return (
                      <tr key={key} className="border-t">
                        <td className="px-3 py-2 text-muted-foreground">{action.label}</td>
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <Select
                              value={current.state}
                              onValueChange={(value: State) => set(key, value)}
                            >
                              <SelectTrigger className="w-44 h-8">
                                <SelectValue placeholder="Наследуется от роли" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value=" ">Наследуется от роли</SelectItem>
                                <SelectItem value="ALLOW">Разрешить</SelectItem>
                                <SelectItem value="DENY">Запретить</SelectItem>
                              </SelectContent>
                            </Select>
                            {current.state === 'ALLOW' && action.code === 'view' && (
                              <div className="flex items-center gap-2">
                                <Label className="text-xs text-muted-foreground">Область:</Label>
                                <Select
                                  value={current.scope ?? 'OWN'}
                                  onValueChange={(value: string) => set(key, 'ALLOW', value as Override['scope'])}
                                >
                                  <SelectTrigger className="w-40 h-8">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent>
                                    <SelectItem value="OWN">Только свои</SelectItem>
                                    <SelectItem value="DEPARTMENT">Подразделение</SelectItem>
                                    <SelectItem value="ALL">Все записи</SelectItem>
                                  </SelectContent>
                                </Select>
                              </div>
                            )}
                          </div>
                        </td>
                      </tr>
                    )
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </ScrollArea>
      </div>

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      )}
      <DialogFooter>
        <Button variant="outline" onClick={onClose}>
          Отмена
        </Button>
        <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} className="gap-2">
          {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Сохранить права
        </Button>
      </DialogFooter>
    </>
  )
}

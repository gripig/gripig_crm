'use client'

import { Fragment, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowLeft, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Checkbox } from '@/components/ui/checkbox'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api, ApiClientError } from '@/lib/api-client'
import { useHashRoute } from '@/hooks/use-hash-route'

interface CatalogModule {
  module: string
  label: string
  actions: { code: string; label: string }[]
}

interface PermissionRow {
  module: string
  action: string
  allowed: boolean
  scope: 'ALL' | 'DEPARTMENT' | 'OWN' | null
}

interface RoleInfo {
  role: { id: string; name: string; description: string | null; userCount: number; createdAt: string }
  permissions: { module: string; action: string; allowed: boolean; scope: PermissionRow['scope'] }[]
}

const SCOPES: { value: 'OWN' | 'DEPARTMENT' | 'ALL'; label: string }[] = [
  { value: 'OWN', label: 'Только свои' },
  { value: 'DEPARTMENT', label: 'Подразделение' },
  { value: 'ALL', label: 'Все записи' },
]

type RowsMap = Record<string, { allowed: boolean; scope: PermissionRow['scope'] }>

export function RoleEditView({ roleId }: { roleId: string }) {
  const { navigate } = useHashRoute()

  const catalogQuery = useQuery({
    queryKey: ['permissions-catalog'],
    queryFn: () => api<{ modules: CatalogModule[] }>('/permissions/catalog'),
  })
  const roleQuery = useQuery({
    queryKey: ['role', roleId],
    queryFn: () => api<RoleInfo>(`/roles/${roleId}`),
  })

  if (roleQuery.isLoading || catalogQuery.isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-24 w-full" />
        <Skeleton className="h-64 w-full" />
      </div>
    )
  }
  if (!roleQuery.data) {
    return (
      <div className="rounded-lg border bg-muted/30 p-8 text-center">
        <p className="text-lg font-medium">Роль не найдена</p>
        <p className="mt-1 text-sm text-muted-foreground">Возможно, она была удалена.</p>
      </div>
    )
  }

  const modules = catalogQuery.data?.modules ?? []
  const initialRows: RowsMap = {}
  for (const permission of roleQuery.data.permissions) {
    if (permission.allowed) {
      initialRows[`${permission.module}:${permission.action}`] = { allowed: true, scope: permission.scope }
    }
  }

  return (
    <RoleEditForm
      key={roleId}
      roleId={roleId}
      initialName={roleQuery.data.role.name}
      initialDescription={roleQuery.data.role.description ?? ''}
      initialRows={initialRows}
      modules={modules}
      onBack={() => navigate('/settings/roles')}
    />
  )
}

function RoleEditForm({
  roleId,
  initialName,
  initialDescription,
  initialRows,
  modules,
  onBack,
}: {
  roleId: string
  initialName: string
  initialDescription: string
  initialRows: RowsMap
  modules: CatalogModule[]
  onBack: () => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(initialName)
  const [description, setDescription] = useState(initialDescription)
  const [rows, setRows] = useState<RowsMap>(initialRows)
  const [error, setError] = useState<string | null>(null)

  const saveInfoMutation = useMutation({
    mutationFn: () => api(`/roles/${roleId}`, { method: 'PATCH', body: { name, description: description || null } }),
    onSuccess: () => {
      toast.success('Название и описание сохранены')
      queryClient.invalidateQueries({ queryKey: ['role', roleId] })
      queryClient.invalidateQueries({ queryKey: ['roles'] })
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : 'Не удалось сохранить'),
  })

  const savePermissionsMutation = useMutation({
    mutationFn: () => {
      const list: PermissionRow[] = modules.flatMap((moduleRow) =>
        moduleRow.actions.map((action) => {
          const cell = rows[`${moduleRow.module}:${action.code}`]
          return {
            module: moduleRow.module,
            action: action.code,
            allowed: !!cell?.allowed,
            scope: cell?.allowed ? (action.code === 'view' ? cell.scope ?? 'OWN' : null) : null,
          }
        }),
      )
      return api(`/roles/${roleId}/permissions`, { method: 'PUT', body: { rows: list } })
    },
    onSuccess: () => {
      toast.success('Права сохранены и применены ко всем сотрудникам с этой ролью')
      queryClient.invalidateQueries({ queryKey: ['role', roleId] })
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Не удалось сохранить права'),
  })

  function toggle(key: string, checked: boolean) {
    setRows((prev) => ({ ...prev, [key]: { allowed: checked, scope: prev[key]?.scope ?? null } }))
  }

  function setScope(key: string, scope: 'OWN' | 'DEPARTMENT' | 'ALL') {
    setRows((prev) => ({ ...prev, [key]: { allowed: true, scope } }))
  }

  return (
    <div className="space-y-4">
      <div>
        <Button variant="ghost" className="gap-2 mb-2" onClick={onBack}>
          <ArrowLeft className="h-4 w-4" />
          К списку ролей
        </Button>
        <h2 className="text-lg font-semibold">Роль «{name}»</h2>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Название и описание</CardTitle>
          <CardDescription>Суперадминистратор всегда имеет полный доступ — роли на него не влияют.</CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="role-name">Название</Label>
            <Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="role-desc">Описание</Label>
            <Input id="role-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <Button
              variant="outline"
              onClick={() => saveInfoMutation.mutate()}
              disabled={saveInfoMutation.isPending || !name.trim()}
              className="gap-2"
            >
              {saveInfoMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Сохранить
            </Button>
          </div>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Права доступа</CardTitle>
          <CardDescription>
            Отметьте разрешённые действия. Для «Просмотра» выберите область видимости записей: только свои, подразделение или все.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <table className="w-full text-sm min-w-[640px]">
            <thead>
              <tr className="text-muted-foreground text-xs uppercase tracking-wide">
                <th className="text-left font-medium py-2 px-2 w-40">Модуль</th>
                <th className="text-left font-medium py-2 px-2">Действие</th>
                <th className="text-center font-medium py-2 px-2 w-24">Разрешено</th>
                <th className="text-left font-medium py-2 px-2 w-52">Область видимости</th>
              </tr>
            </thead>
            <tbody>
              {modules.map((moduleRow) => (
                <Fragment key={moduleRow.module}>
                  <tr className="bg-muted/50">
                    <td colSpan={4} className="px-2 py-2 font-medium">
                      {moduleRow.label}
                    </td>
                  </tr>
                  {moduleRow.actions.map((action) => {
                    const key = `${moduleRow.module}:${action.code}`
                    const cell = rows[key]
                    return (
                      <tr key={key} className="border-t">
                        <td className="px-2 py-2 text-muted-foreground">{moduleRow.label}</td>
                        <td className="px-2 py-2">{action.label}</td>
                        <td className="px-2 py-2 text-center">
                          <Checkbox
                            checked={!!cell?.allowed}
                            onCheckedChange={(checked) => toggle(key, !!checked)}
                            aria-label={`${moduleRow.label}: ${action.label}`}
                          />
                        </td>
                        <td className="px-2 py-2">
                          {action.code === 'view' && cell?.allowed ? (
                            <Select
                              value={cell.scope ?? 'OWN'}
                              onValueChange={(value: 'OWN' | 'DEPARTMENT' | 'ALL') => setScope(key, value)}
                            >
                              <SelectTrigger className="h-8 w-44">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                {SCOPES.map((scope) => (
                                  <SelectItem key={scope.value} value={scope.value}>
                                    {scope.label}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          ) : (
                            action.code === 'view' && <span className="text-xs text-muted-foreground">—</span>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </Fragment>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {error && (
        <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </div>
      )}

      <div className="flex justify-end">
        <Button
          onClick={() => savePermissionsMutation.mutate()}
          disabled={savePermissionsMutation.isPending}
          className="gap-2"
        >
          {savePermissionsMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
          Сохранить права
        </Button>
      </div>
    </div>
  )
}

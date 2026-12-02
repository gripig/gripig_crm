'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import { Plus, Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm } from '@/hooks/use-session'
import { useHashRoute } from '@/hooks/use-hash-route'

export interface RoleRow {
  id: string
  name: string
  description: string | null
  userCount: number
  createdAt: string
}

export function RolesView() {
  const hasPerm = useHasPerm()
  const canManage = hasPerm('users', 'manage')
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()
  const [createOpen, setCreateOpen] = useState(false)
  const [name, setName] = useState('')
  const [description, setDescription] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<RoleRow | null>(null)

  const rolesQuery = useQuery({
    queryKey: ['roles'],
    queryFn: () => api<RoleRow[]>('/roles'),
  })

  const createMutation = useMutation({
    mutationFn: () => api<RoleRow>('/roles', { method: 'POST', body: { name, description: description || null } }),
    onSuccess: (role) => {
      toast.success('Роль создана')
      queryClient.invalidateQueries({ queryKey: ['roles'] })
      setCreateOpen(false)
      setName('')
      setDescription('')
      navigate(`/settings/roles/${role.id}`)
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Не удалось создать роль'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/roles/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Роль удалена')
      queryClient.invalidateQueries({ queryKey: ['roles'] })
      setDeleteTarget(null)
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : 'Не удалось удалить роль'),
  })

  return (
    <div className="space-y-4">
      <div className="flex items-center">
        <p className="text-sm text-muted-foreground">
          Роли определяют, какие разделы и действия доступны сотрудникам. Права настраиваются для каждого модуля отдельно.
        </p>
        {canManage && (
          <Button className="ml-auto gap-2" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Создать роль
          </Button>
        )}
      </div>

      <div className="rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Роль</TableHead>
              <TableHead className="hidden sm:table-cell">Описание</TableHead>
              <TableHead>Сотрудников</TableHead>
              <TableHead className="hidden md:table-cell">Создана</TableHead>
              {canManage && <TableHead className="w-24 text-right">Действия</TableHead>}
            </TableRow>
          </TableHeader>
          <TableBody>
            {rolesQuery.isLoading ? (
              Array.from({ length: 3 }).map((_, i) => (
                <TableRow key={i}>
                  <TableCell><Skeleton className="h-4 w-full" /></TableCell>
                  <TableCell className="hidden sm:table-cell"><Skeleton className="h-4 w-full" /></TableCell>
                  <TableCell><Skeleton className="h-4 w-8" /></TableCell>
                  <TableCell className="hidden md:table-cell"><Skeleton className="h-4 w-24" /></TableCell>
                  {canManage && <TableCell />}
                </TableRow>
              ))
            ) : (rolesQuery.data ?? []).length === 0 ? (
              <TableRow>
                <TableCell colSpan={5} className="h-24 text-center text-muted-foreground">
                  Ролей пока нет. Создайте первую роль, например «Менеджер».
                </TableCell>
              </TableRow>
            ) : (
              (rolesQuery.data ?? []).map((role) => (
                <TableRow key={role.id}>
                  <TableCell className="font-medium">
                    <button
                      className="hover:underline text-left"
                      onClick={() => navigate(`/settings/roles/${role.id}`)}
                    >
                      {role.name}
                    </button>
                  </TableCell>
                  <TableCell className="hidden sm:table-cell text-sm text-muted-foreground max-w-64 truncate">
                    {role.description ?? '—'}
                  </TableCell>
                  <TableCell>{role.userCount}</TableCell>
                  <TableCell className="hidden md:table-cell text-sm text-muted-foreground">
                    {format(new Date(role.createdAt), 'd MMM yyyy', { locale: ru })}
                  </TableCell>
                  {canManage && (
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button variant="ghost" size="icon" aria-label="Изменить" onClick={() => navigate(`/settings/roles/${role.id}`)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          aria-label="Удалить"
                          className="text-destructive hover:text-destructive"
                          disabled={role.userCount > 0}
                          onClick={() => setDeleteTarget(role)}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  )}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Новая роль</DialogTitle>
            <DialogDescription>Например: «Менеджер», «Оператор», «Наблюдатель».</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="role-name">Название</Label>
              <Input id="role-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label htmlFor="role-desc">Описание (необязательно)</Label>
              <Input id="role-desc" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            {error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>
              Отмена
            </Button>
            <Button onClick={() => createMutation.mutate()} disabled={!name.trim() || createMutation.isPending} className="gap-2">
              {createMutation.isPending && <Plus className="h-4 w-4 animate-pulse" />}
              Создать
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить роль?</AlertDialogTitle>
            <AlertDialogDescription>
              Роль «{deleteTarget?.name}» будет удалена. Это действие нельзя отменить.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

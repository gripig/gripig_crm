'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, Plus, Pencil, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm } from '@/hooks/use-session'

interface DepartmentRow {
  id: string
  name: string
  parentId: string | null
  userCount: number
}

/** Строит дерево отделов из плоского списка */
function buildTree(list: DepartmentRow[]) {
  const byParent = new Map<string | null, DepartmentRow[]>()
  for (const item of list) {
    const parentKey = item.parentId && list.some((d) => d.id === item.parentId) ? item.parentId : null
    const bucket = byParent.get(parentKey) ?? []
    bucket.push(item)
    byParent.set(parentKey, bucket)
  }
  const ordered: { item: DepartmentRow; depth: number }[] = []
  const visit = (parent: string | null, depth: number) => {
    for (const item of (byParent.get(parent) ?? []).sort((a, b) => a.name.localeCompare(b.name))) {
      ordered.push({ item, depth })
      visit(item.id, depth + 1)
    }
  }
  visit(null, 0)
  return ordered
}

export function DepartmentsView() {
  const hasPerm = useHasPerm()
  const canManage = hasPerm('users', 'manage')
  const queryClient = useQueryClient()
  const [dialog, setDialog] = useState<{ open: boolean; editing?: DepartmentRow }>({ open: false })
  const [name, setName] = useState('')
  const [parentId, setParentId] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<DepartmentRow | null>(null)

  const listQuery = useQuery({
    queryKey: ['departments'],
    queryFn: () => api<DepartmentRow[]>('/departments'),
  })

  function openCreate() {
    setName('')
    setParentId('')
    setError(null)
    setDialog({ open: true })
  }

  function openEdit(item: DepartmentRow) {
    setName(item.name)
    setParentId(item.parentId ?? '')
    setError(null)
    setDialog({ open: true, editing: item })
  }

  const saveMutation = useMutation({
    mutationFn: () => {
      const body = { name, parentId: parentId || null }
      if (dialog.editing) return api(`/departments/${dialog.editing.id}`, { method: 'PATCH', body })
      return api('/departments', { method: 'POST', body })
    },
    onSuccess: () => {
      toast.success(dialog.editing ? 'Отдел обновлён' : 'Отдел создан')
      queryClient.invalidateQueries({ queryKey: ['departments'] })
      queryClient.invalidateQueries({ queryKey: ['departments-options'] })
      setDialog({ open: false })
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Не удалось сохранить отдел'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/departments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Отдел удалён')
      queryClient.invalidateQueries({ queryKey: ['departments'] })
      queryClient.invalidateQueries({ queryKey: ['departments-options'] })
      setDeleteTarget(null)
    },
    onError: (err) => toast.error(err instanceof ApiClientError ? err.message : 'Не удалось удалить отдел'),
  })

  const tree = buildTree(listQuery.data ?? [])

  return (
    <div className="space-y-4">
      <div className="flex items-center">
        <p className="text-sm text-muted-foreground">
          Отделы используются для ограничения видимости записей (уровень «Подразделение») и включают дочерние отделы.
        </p>
        {canManage && (
          <Button className="ml-auto gap-2" onClick={openCreate}>
            <Plus className="h-4 w-4" />
            Добавить отдел
          </Button>
        )}
      </div>

      <div className="rounded-lg border divide-y">
        {listQuery.isLoading && <div className="p-4 text-sm text-muted-foreground">Загрузка…</div>}
        {!listQuery.isLoading && tree.length === 0 && (
          <div className="p-6 text-center text-sm text-muted-foreground">
            Отделов пока нет. Создайте первый отдел, чтобы использовать уровень доступа «Подразделение».
          </div>
        )}
        {tree.map(({ item, depth }) => (
          <div key={item.id} className="flex items-center gap-3 px-4 py-3" style={{ paddingLeft: `${16 + depth * 24}px` }}>
            <NetworkIcon depth={depth} />
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium">{item.name}</div>
              <div className="text-xs text-muted-foreground">Сотрудников: {item.userCount}</div>
            </div>
            {canManage && (
              <div className="flex gap-1">
                <Button variant="ghost" size="icon" aria-label="Изменить" onClick={() => openEdit(item)}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Удалить"
                  className="text-destructive hover:text-destructive"
                  disabled={item.userCount > 0}
                  onClick={() => setDeleteTarget(item)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>

      <Dialog open={dialog.open} onOpenChange={(open) => !open && setDialog({ open })}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{dialog.editing ? 'Редактирование отдела' : 'Новый отдел'}</DialogTitle>
            <DialogDescription>Отдел может быть вложен в другой отдел.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="dept-name">Название</Label>
              <Input id="dept-name" value={name} onChange={(e) => setName(e.target.value)} />
            </div>
            <div className="space-y-2">
              <Label>Родительский отдел</Label>
              <Select value={parentId} onValueChange={setParentId}>
                <SelectTrigger>
                  <SelectValue placeholder="Корневой отдел" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value=" ">Корневой отдел</SelectItem>
                  {(listQuery.data ?? [])
                    .filter((d) => d.id !== dialog.editing?.id)
                    .map((d) => (
                      <SelectItem key={d.id} value={d.id}>
                        {d.name}
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>
            {error && (
              <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
                {error}
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setDialog({ open: false })}>
              Отмена
            </Button>
            <Button onClick={() => saveMutation.mutate()} disabled={!name.trim() || saveMutation.isPending} className="gap-2">
              {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
              Сохранить
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить отдел?</AlertDialogTitle>
            <AlertDialogDescription>Отдел «{deleteTarget?.name}» будет удалён. Действие нельзя отменить.</AlertDialogDescription>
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

function NetworkIcon({ depth }: { depth: number }) {
  return <span className="text-muted-foreground font-mono text-xs w-4">{depth > 0 ? '└' : '·'}</span>
}

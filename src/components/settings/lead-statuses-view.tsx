'use client'

// Настройка статусов (этапов) лидов (ТЗ §8.2) — управление суперадминистратором.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  Home,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm } from '@/hooks/use-session'
import type { LeadStatusRow } from '@/components/leads/lead-types'

const KIND_LABELS: Record<string, string> = {
  OPEN: 'Открытый',
  LOST: 'Потерян',
  CONVERTED: 'Конвертирован',
}

export function LeadStatusesView() {
  const hasPerm = useHasPerm()
  const canManage = hasPerm('settings', 'manage')
  const queryClient = useQueryClient()

  const [editStatus, setEditStatus] = useState<LeadStatusRow | null>(null)
  const [formOpen, setFormOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<LeadStatusRow | null>(null)

  const statusesQuery = useQuery({
    queryKey: ['lead-statuses'],
    queryFn: () => api<{ items: LeadStatusRow[] }>('/settings/lead-statuses'),
  })

  const reorderMutation = useMutation({
    mutationFn: (ids: string[]) => api('/settings/lead-statuses/reorder', { method: 'POST', body: { ids } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['lead-statuses'] }),
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось изменить порядок'),
  })

  const deleteMutation = useMutation({
    mutationFn: (id: string) => api(`/settings/lead-statuses/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Статус удалён')
      queryClient.invalidateQueries({ queryKey: ['lead-statuses'] })
      setDeleteTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить статус'),
  })

  const statuses = statusesQuery.data?.items ?? []

  function move(index: number, direction: -1 | 1) {
    const next = [...statuses]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    reorderMutation.mutate(next.map((s) => s.id))
  }

  if (!canManage) {
    return (
      <div className="rounded-lg border bg-muted/30 p-8 text-center">
        <p className="text-lg font-medium">Недостаточно прав</p>
        <p className="mt-1 text-sm text-muted-foreground">Статусы лидов настраивает суперадминистратор.</p>
      </div>
    )
  }

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Этапы движения лида по доске. Порядок соответствует колонкам Kanban. Первичный статус назначается
          новым лидам; статусы «Потерян» и «Конвертирован» закрывают лид.
        </p>
        <Button
          className="ml-4 gap-2 shrink-0"
          onClick={() => {
            setEditStatus(null)
            setFormOpen(true)
          }}
        >
          <Plus className="h-4 w-4" />
          Статус
        </Button>
      </div>

      <div className="rounded-lg border divide-y">
        {statusesQuery.isLoading ? (
          Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="p-3"><Skeleton className="h-5 w-full" /></div>
          ))
        ) : statuses.length === 0 ? (
          <div className="p-4 text-sm text-muted-foreground">Статусы не настроены</div>
        ) : (
          statuses.map((status, index) => (
            <div key={status.id} className="flex items-center gap-3 p-3">
              <span className="h-3 w-3 rounded-full shrink-0" style={{ backgroundColor: status.color }} />
              <div className="min-w-0">
                <div className="font-medium text-sm flex items-center gap-2">
                  {status.name}
                  {status.isInitial && (
                    <Badge variant="outline" className="gap-1"><Home className="h-3 w-3" />Первичный</Badge>
                  )}
                </div>
                <div className="text-xs text-muted-foreground">
                  {KIND_LABELS[status.kind]} · лидов: {status.leadsCount}
                </div>
              </div>
              <div className="ml-auto flex items-center gap-1">
                <Button variant="ghost" size="icon" disabled={index === 0 || reorderMutation.isPending} aria-label="Выше" onClick={() => move(index, -1)}>
                  <ArrowUp className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" disabled={index === statuses.length - 1 || reorderMutation.isPending} aria-label="Ниже" onClick={() => move(index, 1)}>
                  <ArrowDown className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Редактировать"
                  onClick={() => {
                    setEditStatus(status)
                    setFormOpen(true)
                  }}
                >
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Удалить"
                  className="text-destructive"
                  disabled={status.leadsCount > 0}
                  onClick={() => setDeleteTarget(status)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))
        )}
      </div>

      <StatusFormDialog
        open={formOpen}
        status={editStatus}
        onOpenChange={setFormOpen}
      />

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить статус?</AlertDialogTitle>
            <AlertDialogDescription>
              Статус «{deleteTarget?.name}» будет удалён с доски. Удаление возможно только для статуса без
              лидов.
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

function StatusFormDialog({
  open,
  status,
  onOpenChange,
}: {
  open: boolean
  status: LeadStatusRow | null
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [color, setColor] = useState('#94a3b8')
  const [kind, setKind] = useState<'OPEN' | 'LOST' | 'CONVERTED'>('OPEN')
  const [isInitial, setIsInitial] = useState(false)
  const [loadedFor, setLoadedFor] = useState<string | null>(null)

  // Синхронизация полей с редактируемым статусом при открытии
  if (open && status && loadedFor !== status.id) {
    setName(status.name)
    setColor(status.color)
    setKind(status.kind)
    setIsInitial(status.isInitial)
    setLoadedFor(status.id)
  }
  if (open && !status && loadedFor !== 'new') {
    setName('')
    setColor('#94a3b8')
    setKind('OPEN')
    setIsInitial(false)
    setLoadedFor('new')
  }

  const save = useMutation({
    mutationFn: () => {
      const body = { name, color, kind, isInitial }
      if (status) {
        return api(`/settings/lead-statuses/${status.id}`, { method: 'PATCH', body })
      }
      return api('/settings/lead-statuses', { method: 'POST', body })
    },
    onSuccess: () => {
      toast.success(status ? 'Статус сохранён' : 'Статус создан')
      queryClient.invalidateQueries({ queryKey: ['lead-statuses'] })
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
      onOpenChange(false)
      setLoadedFor(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось сохранить статус'),
  })

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setLoadedFor(null); onOpenChange(next) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{status ? 'Редактирование статуса' : 'Новый статус'}</DialogTitle>
          <DialogDescription>
            Статусы с типом «Потерян» или «Конвертирован» закрывают лид и не участвуют в открытых колонках.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="status-name">Название *</Label>
            <Input id="status-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Согласование" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="status-color">Цвет</Label>
              <div className="flex items-center gap-2">
                <input
                  id="status-color"
                  type="color"
                  className="h-9 w-12 rounded border cursor-pointer bg-transparent"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                />
                <span className="text-sm text-muted-foreground">{color}</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Тип</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="OPEN">Открытый</SelectItem>
                  <SelectItem value="LOST">Потерян</SelectItem>
                  <SelectItem value="CONVERTED">Конвертирован</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={isInitial}
              onChange={(e) => setIsInitial(e.target.checked)}
              className="cursor-pointer"
              disabled={kind !== 'OPEN'}
            />
            Первичный статус (назначается новым лидам)
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setLoadedFor(null); onOpenChange(false) }}>
            Отмена
          </Button>
          <Button disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

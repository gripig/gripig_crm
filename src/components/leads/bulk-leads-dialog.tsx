'use client'

// Массовое изменение лидов (ТЗ §8.2): ответственный или этап.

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
import { useState } from 'react'
import { api, ApiClientError } from '@/lib/api-client'
import { useUserOptions } from '@/components/contacts/reference-hooks'
import type { LeadRow, LeadStatusRow } from '@/components/leads/lead-types'

export function BulkLeadsDialog({
  open,
  leads,
  onOpenChange,
  onDone,
}: {
  open: boolean
  leads: LeadRow[]
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}) {
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const { data: statusData } = useQuery({
    queryKey: ['lead-statuses'],
    queryFn: () => api<{ items: LeadStatusRow[] }>('/settings/lead-statuses'),
    enabled: open,
    staleTime: 30_000,
  })

  const [responsibleId, setResponsibleId] = useState<string>('')
  const [statusId, setStatusId] = useState<string>('')

  const bulk = useMutation({
    mutationFn: () => {
      const body: { ids: string[]; responsibleId?: string; statusId?: string } = { ids: leads.map((l) => l.id) }
      if (responsibleId) body.responsibleId = responsibleId
      if (statusId) body.statusId = statusId
      return api<{ updated: number; skipped: number }>('/leads/bulk', { method: 'PATCH', body })
    },
    onSuccess: (result) => {
      toast.success(`Изменено лидов: ${result.updated}${result.skipped ? `, пропущено: ${result.skipped}` : ''}`)
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
      setResponsibleId('')
      setStatusId('')
      onOpenChange(false)
      onDone?.()
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось выполнить массовое изменение')
    },
  })

  const statuses = (statusData?.items ?? []).filter((s) => s.kind !== 'CONVERTED')

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Массовое изменение лидов</DialogTitle>
          <DialogDescription>
            Выбрано лидов: {leads.length}. Укажите нового ответственного и/или этап — изменения применятся ко
            всем выбранным лидам.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label>Новый ответственный</Label>
            <Select value={responsibleId || 'keep'} onValueChange={(v) => setResponsibleId(v === 'keep' ? '' : v)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="keep">— Оставить как есть —</SelectItem>
                {(users?.items ?? []).map((u) => (
                  <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Новый этап</Label>
            <Select value={statusId || 'keep'} onValueChange={(v) => setStatusId(v === 'keep' ? '' : v)}>
              <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="keep">— Оставить как есть —</SelectItem>
                {statuses.map((s) => (
                  <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button disabled={bulk.isPending || (!responsibleId && !statusId)} onClick={() => bulk.mutate()}>
            {bulk.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Применить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

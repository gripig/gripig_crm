'use client'

// Массовое изменение сделок (ТЗ §9): ответственный или этап внутри одной воронки.

import { useState } from 'react'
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
import { api, ApiClientError } from '@/lib/api-client'
import { useUserOptions } from '@/components/contacts/reference-hooks'
import type { DealRow, PipelineRow } from '@/components/deals/deal-types'

export function BulkDealsDialog({
  open,
  deals,
  onOpenChange,
  onDone,
}: {
  open: boolean
  deals: DealRow[]
  onOpenChange: (open: boolean) => void
  onDone?: () => void
}) {
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const [responsibleId, setResponsibleId] = useState<string>('')
  const [stageId, setStageId] = useState<string>('')

  const { data: pipelinesData } = useQuery({
    queryKey: ['pipelines-options'],
    queryFn: () => api<{ items: PipelineRow[] }>('/pipelines'),
    enabled: open,
    staleTime: 30_000,
  })

  // Этапы доступны, только если все выбранные сделки в одной воронке
  const pipelineIds = [...new Set(deals.map((d) => d.pipelineId))]
  const singlePipeline = pipelineIds.length === 1 ? pipelinesData?.items.find((p) => p.id === pipelineIds[0]) : null
  const openStages = (singlePipeline?.stages ?? []).filter(
    (s) => s.kind === 'OPEN' && !deals.some((d) => d.stageId === s.id) || s.kind === 'OPEN',
  )

  const bulk = useMutation({
    mutationFn: () => {
      const body: { ids: string[]; responsibleId?: string; stageId?: string } = { ids: deals.map((d) => d.id) }
      if (responsibleId) body.responsibleId = responsibleId
      if (stageId) body.stageId = stageId
      return api<{ updated: number; skipped: number }>('/deals/bulk', { method: 'PATCH', body })
    },
    onSuccess: (result) => {
      toast.success(`Изменено сделок: ${result.updated}${result.skipped ? `, пропущено: ${result.skipped}` : ''}`)
      queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
      setResponsibleId('')
      setStageId('')
      onOpenChange(false)
      onDone?.()
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось выполнить массовое изменение')
    },
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Массовое изменение сделок</DialogTitle>
          <DialogDescription>
            Выбрано сделок: {deals.length}. Укажите нового ответственного и/или этап.
            {deals.some((d) => d.closedAt) && ' Внимание: среди выбранных есть закрытые сделки — смена этапа для них недоступна.'}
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
            {singlePipeline ? (
              <Select value={stageId || 'keep'} onValueChange={(v) => setStageId(v === 'keep' ? '' : v)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="keep">— Оставить как есть —</SelectItem>
                  {openStages.map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            ) : (
              <p className="text-sm text-muted-foreground">
                Этап нельзя изменить массово: выбранные сделки принадлежат разным воронкам.
              </p>
            )}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button disabled={bulk.isPending || (!responsibleId && !stageId)} onClick={() => bulk.mutate()}>
            {bulk.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Применить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

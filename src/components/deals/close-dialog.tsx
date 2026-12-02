'use client'

// Диалог закрытия сделки (ТЗ §9): успех или проигрыш с причиной.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, ThumbsDown, ThumbsUp } from 'lucide-react'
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
import { Textarea } from '@/components/ui/textarea'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api, ApiClientError } from '@/lib/api-client'
import type { DealRow, LossReasonRow } from '@/components/deals/deal-types'

export function CloseDealDialog({
  open,
  deal,
  onOpenChange,
}: {
  open: boolean
  deal: DealRow
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [result, setResult] = useState<'WON' | 'LOST'>('WON')
  const [lossReasonId, setLossReasonId] = useState('')
  const [comment, setComment] = useState('')
  const [initialized, setInitialized] = useState<string | null>(null)

  if (open && initialized !== deal.id) {
    setInitialized(deal.id)
    setResult('WON')
    setLossReasonId('')
    setComment('')
  }

  const { data: reasonsData } = useQuery({
    queryKey: ['loss-reasons'],
    queryFn: () => api<{ items: LossReasonRow[] }>('/loss-reasons'),
    enabled: open,
    staleTime: 60_000,
  })

  const close = useMutation({
    mutationFn: () =>
      api<DealRow>(`/deals/${deal.id}/close`, {
        method: 'POST',
        body: {
          result,
          lossReasonId: result === 'LOST' ? lossReasonId || undefined : null,
          comment: comment || null,
        },
      }),
    onSuccess: (updated) => {
      toast.success(updated.closeResult === 'WON' ? 'Сделка успешно закрыта' : 'Сделка закрыта как проигранная')
      queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['deal', deal.id] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
      setInitialized(null)
      onOpenChange(false)
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось закрыть сделку')
    },
  })

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setInitialized(null); onOpenChange(next) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Закрытие сделки</DialogTitle>
          <DialogDescription>
            Сделка будет перемещена в закрывающий этап воронки. Операция фиксируется в истории сделки.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <Button
              type="button"
              variant={result === 'WON' ? 'default' : 'outline'}
              className={result === 'WON' ? 'bg-emerald-600 hover:bg-emerald-600/90' : ''}
              onClick={() => setResult('WON')}
            >
              <ThumbsUp className="h-4 w-4 mr-2" />
              Успешно
            </Button>
            <Button
              type="button"
              variant={result === 'LOST' ? 'default' : 'outline'}
              className={result === 'LOST' ? 'bg-red-600 hover:bg-red-600/90' : ''}
              onClick={() => setResult('LOST')}
            >
              <ThumbsDown className="h-4 w-4 mr-2" />
              Проиграна
            </Button>
          </div>
          {result === 'LOST' && (
            <div className="space-y-1.5">
              <Label>Причина проигрыша *</Label>
              <Select value={lossReasonId || undefined} onValueChange={setLossReasonId}>
                <SelectTrigger className="w-full"><SelectValue placeholder="Выберите причину" /></SelectTrigger>
                <SelectContent>
                  {(reasonsData?.items ?? []).map((r) => (
                    <SelectItem key={r.id} value={r.id}>{r.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="close-comment">Комментарий</Label>
            <Textarea
              id="close-comment"
              rows={3}
              placeholder="Итоги и выводы…"
              value={comment}
              onChange={(e) => setComment(e.target.value)}
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setInitialized(null); onOpenChange(false) }}>
            Отмена
          </Button>
          <Button disabled={close.isPending || (result === 'LOST' && !lossReasonId)} onClick={() => close.mutate()}>
            {close.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Закрыть сделку
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

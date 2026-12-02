'use client'

// Диалог конвертации лида в сделку (ТЗ §8.4): сделка создаётся атомарно,
// контакт и компания привязываются без дублей.

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { ArrowRightLeft, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api, ApiClientError } from '@/lib/api-client'
import { useHashRoute } from '@/hooks/use-hash-route'
import type { LeadRow } from '@/components/leads/lead-types'

interface Pipeline {
  id: string
  name: string
  isDefault: boolean
}
interface Stage {
  id: string
  name: string
  color: string
}

interface ConvertResponse {
  dealId: string
  contactId: string
  companyId: string | null
  contactCreated: boolean
  companyCreated: boolean
}

export function ConvertDialog({
  open,
  lead,
  onOpenChange,
}: {
  open: boolean
  lead: LeadRow
  onOpenChange: (open: boolean) => void
}) {
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()

  // Сброс полей при открытии другого лида — через производящее сравнение в рендере
  const [initializedFor, setInitializedFor] = useState<string | null>(null)
  const [dealTitle, setDealTitle] = useState('')
  const [amount, setAmount] = useState('')
  const [contactName, setContactName] = useState('')
  const [companyName, setCompanyName] = useState('')
  const [pipelineId, setPipelineId] = useState('')
  const [stageId, setStageId] = useState('')

  if (open && initializedFor !== lead.id) {
    setInitializedFor(lead.id)
    setDealTitle(lead.title)
    setAmount('')
    setContactName(lead.clientName ?? '')
    setCompanyName(lead.companyName ?? '')
    setPipelineId('')
    setStageId('')
  }

  const pipelines = useQuery({
    queryKey: ['pipelines-options'],
    queryFn: () => api<{ items: Pipeline[] }>('/pipelines'),
    enabled: open,
  })

  const stages = useQuery({
    queryKey: ['pipeline-stages-options', pipelineId],
    queryFn: () => api<{ items: Stage[] }>(`/pipelines/${pipelineId}/stages`),
    enabled: open && !!pipelineId,
  })

  // Значения по умолчанию вычисляются — без эффектов
  const pipelineItems = pipelines.data?.items ?? []
  const selectedPipelineId =
    pipelineItems.find((p) => p.id === pipelineId)?.id ?? pipelineItems.find((p) => p.isDefault)?.id ?? pipelineItems[0]?.id ?? ''
  const stageItems = stages.data?.items ?? []
  const selectedStageId = stageItems.some((s) => s.id === stageId) ? stageId : stageItems[0]?.id ?? ''

  const convert = useMutation({
    mutationFn: () =>
      api<ConvertResponse>(`/leads/${lead.id}/convert`, {
        method: 'POST',
        body: {
          dealTitle: dealTitle || undefined,
          amount: amount || null,
          pipelineId: selectedPipelineId || undefined,
          stageId: selectedStageId || undefined,
          contactName: contactName || null,
          companyName: companyName || null,
        },
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['lead'] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
      queryClient.invalidateQueries({ queryKey: ['company-options'] })
      toast.success(
        [
          'Сделка создана',
          result.contactCreated ? 'контакт добавлен' : 'контакт привязан',
          result.companyCreated ? 'компания добавлена' : '',
        ]
          .filter(Boolean)
          .join(', '),
      )
      setInitializedFor(null)
      onOpenChange(false)
      navigate(`/deals/${result.dealId}`)
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось конвертировать лид')
    },
  })

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setInitializedFor(null); onOpenChange(next) }}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ArrowRightLeft className="h-5 w-5" />
            Конвертация лида в сделку
          </DialogTitle>
          <DialogDescription>
            Будут созданы сделка, контакт и компания (при отсутствии похожих). Лид получит статус
            «Конвертирован». Операция выполняется целиком: при ошибке ничего не изменится.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="conv-title">Название сделки *</Label>
            <Input id="conv-title" value={dealTitle} onChange={(e) => setDealTitle(e.target.value)} />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="conv-amount">Сумма, ₽</Label>
              <Input id="conv-amount" inputMode="decimal" placeholder="150 000" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label>Воронка и этап</Label>
              <div className="flex gap-2">
                <Select value={selectedPipelineId || undefined} onValueChange={setPipelineId}>
                  <SelectTrigger className="w-1/2"><SelectValue placeholder="Воронка" /></SelectTrigger>
                  <SelectContent>
                    {pipelineItems.map((p) => (
                      <SelectItem key={p.id} value={p.id}>{p.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select value={selectedStageId || undefined} onValueChange={setStageId}>
                  <SelectTrigger className="w-1/2"><SelectValue placeholder="Этап" /></SelectTrigger>
                  <SelectContent>
                    {stageItems.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="conv-contact">Имя клиента</Label>
              <Input id="conv-contact" value={contactName} onChange={(e) => setContactName(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="conv-company">Компания</Label>
              <Input id="conv-company" value={companyName} onChange={(e) => setCompanyName(e.target.value)} />
              <p className="text-xs text-muted-foreground">Похожая компания будет привязана, а не создана заново.</p>
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setInitializedFor(null); onOpenChange(false) }}>
            Отмена
          </Button>
          <Button disabled={convert.isPending || !dealTitle.trim()} onClick={() => convert.mutate()}>
            {convert.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Конвертировать
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

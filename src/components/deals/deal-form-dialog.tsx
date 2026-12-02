'use client'

// Форма создания/редактирования сделки (ТЗ §9).

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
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
import { Input } from '@/components/ui/input'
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
import { useHasPerm } from '@/hooks/use-session'
import { useSourceOptions, useUserOptions } from '@/components/contacts/reference-hooks'
import type { DealRow, PipelineRow } from '@/components/deals/deal-types'

const formSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название сделки').max(200),
  amount: z.string().trim().max(20).optional(),
  contactId: z.string().optional(),
  companyId: z.string().optional(),
  sourceId: z.string().optional(),
  expectedCloseDate: z.string().max(10).optional(),
  comment: z.string().trim().max(2000).optional(),
  responsibleId: z.string().optional(),
  stageId: z.string().optional(),
})

type FormValues = z.infer<typeof formSchema>

export function DealFormDialog({
  open,
  deal,
  defaultPipelineId,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  deal?: DealRow
  defaultPipelineId?: string
  onOpenChange: (open: boolean) => void
  onSaved?: (deal: { id: string }) => void
}) {
  const hasPerm = useHasPerm()
  const canReassign = hasPerm('deals', 'reassign')
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const { data: sources } = useSourceOptions()
  const [errorText, setErrorText] = useState<string | null>(null)

  const pipelinesQuery = useQuery({
    queryKey: ['pipelines-options'],
    queryFn: () => api<{ items: PipelineRow[] }>('/pipelines'),
    enabled: open,
    staleTime: 30_000,
  })

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: '',
      amount: '',
      contactId: '',
      companyId: '',
      sourceId: '',
      expectedCloseDate: '',
      comment: '',
      responsibleId: '',
      stageId: '',
    },
  })

  const contactSearch = form.watch('contactId') // перечитывается при выборе
  void contactSearch
  const { data: contactOptions } = useQuery({
    queryKey: ['contact-options', ''],
    queryFn: () => api<{ items: { id: string; firstName: string; lastName: string }[] }>('/contacts', { query: { pageSize: 100 } }),
    enabled: open,
    select: (data) => data.items.map((c) => ({ id: c.id, name: [c.lastName, c.firstName].filter(Boolean).join(' ') })),
    staleTime: 30_000,
  })

  const { data: companyOptions } = useQuery({
    queryKey: ['company-options', ''],
    queryFn: () => api<{ items: { id: string; name: string }[] }>('/companies', { query: { pageSize: 100, sort: 'name', dir: 'asc' } }),
    enabled: open,
    select: (data) => data.items,
    staleTime: 30_000,
  })

  // Открытие: синхронизация значений формы (без useEffect — при смене open/deal)
  const [initialized, setInitialized] = useState<string | null>(null)
  const key = deal?.id ?? 'new'
  if (open && initialized !== key) {
    setInitialized(key)
    setErrorText(null)
    form.reset({
      title: deal?.title ?? '',
      amount: deal?.amount ?? '',
      contactId: deal?.contactId ?? '',
      companyId: deal?.companyId ?? '',
      sourceId: deal?.sourceId ?? '',
      expectedCloseDate: deal?.expectedCloseDate ?? '',
      comment: deal?.comment ?? '',
      responsibleId: deal?.responsibleId ?? '',
      stageId: '',
    })
  }

  const pipelines = pipelinesQuery.data?.items ?? []
  const pipelineForDeal = deal
    ? pipelines.find((p) => p.id === deal.pipelineId)
    : pipelines.find((p) => p.id === defaultPipelineId) ?? pipelines.find((p) => p.isDefault) ?? pipelines[0]
  const openStages = (pipelineForDeal?.stages ?? []).filter((s) => s.kind === 'OPEN')

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = {
        ...values,
        amount: values.amount || null,
        contactId: values.contactId || null,
        companyId: values.companyId || null,
        sourceId: values.sourceId || null,
        expectedCloseDate: values.expectedCloseDate || null,
        comment: values.comment || null,
        responsibleId: values.responsibleId || undefined,
        pipelineId: pipelineForDeal?.id,
        stageId: values.stageId || undefined,
      }
      if (deal) {
        return api<DealRow>(`/deals/${deal.id}`, { method: 'PATCH', body: payload })
      }
      return api<DealRow>('/deals', { method: 'POST', body: payload })
    },
    onSuccess: (result) => {
      toast.success(deal ? 'Сделка сохранена' : 'Сделка создана')
      queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['deal'] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
      onOpenChange(false)
      onSaved?.(result)
    },
    onError: (error) => {
      setErrorText(error instanceof ApiClientError ? error.message : 'Не удалось сохранить сделку')
    },
  })

  const submit = form.handleSubmit((values) => {
    setErrorText(null)
    save.mutate(values)
  })

  const responsibleOptions = (users?.items ?? []).filter(
    (u) => !deal || canReassign || u.id === deal.responsibleId,
  )

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setInitialized(null); onOpenChange(next) }}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{deal ? 'Редактирование сделки' : 'Новая сделка'}</DialogTitle>
          <DialogDescription>
            Воронка и этап{deal ? ' — только выбор начального этапа при создании' : ''}; перемещение выполняется
            на доске. {pipelineForDeal ? `Воронка: ${pipelineForDeal.name}.` : ''}
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="deal-title">Название *</Label>
            <Input id="deal-title" placeholder="Поставка оборудования" {...form.register('title')} />
            {form.formState.errors.title && (
              <p className="text-xs text-destructive">{form.formState.errors.title.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="deal-amount">Сумма, ₽</Label>
              <Input id="deal-amount" inputMode="decimal" placeholder="150 000" {...form.register('amount')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="deal-close-date">Планируемая дата закрытия</Label>
              <Input id="deal-close-date" type="date" {...form.register('expectedCloseDate')} />
            </div>
            <div className="space-y-1.5">
              <Label>Контакт</Label>
              <Select
                value={form.watch('contactId') || 'none'}
                onValueChange={(value) => form.setValue('contactId', value === 'none' ? '' : value)}
              >
                <SelectTrigger className="w-full"><SelectValue placeholder="Не указан" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Не указан</SelectItem>
                  {(contactOptions ?? []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Компания</Label>
              <Select
                value={form.watch('companyId') || 'none'}
                onValueChange={(value) => form.setValue('companyId', value === 'none' ? '' : value)}
              >
                <SelectTrigger className="w-full"><SelectValue placeholder="Не указана" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Не указана</SelectItem>
                  {(companyOptions ?? []).map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            {!deal && (
              <div className="space-y-1.5">
                <Label>Начальный этап</Label>
                <Select
                  value={form.watch('stageId') || 'first'}
                  onValueChange={(value) => form.setValue('stageId', value === 'first' ? '' : value)}
                >
                  <SelectTrigger className="w-full"><SelectValue placeholder="Первый" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="first">Первый этап воронки</SelectItem>
                    {openStages.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <div className="space-y-1.5">
              <Label>Источник</Label>
              <Select
                value={form.watch('sourceId') || 'none'}
                onValueChange={(value) => form.setValue('sourceId', value === 'none' ? '' : value)}
              >
                <SelectTrigger className="w-full"><SelectValue placeholder="Не указан" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Не указан</SelectItem>
                  {(sources?.items ?? []).map((s) => (
                    <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Ответственный</Label>
              <Select
                value={form.watch('responsibleId') || (deal ? deal.responsibleId : undefined)}
                disabled={!canReassign && !!deal}
                onValueChange={(value) => form.setValue('responsibleId', value)}
              >
                <SelectTrigger className="w-full"><SelectValue placeholder="Вы" /></SelectTrigger>
                <SelectContent>
                  {responsibleOptions.map((u) => (
                    <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="deal-comment">Комментарий</Label>
            <Textarea id="deal-comment" rows={3} {...form.register('comment')} />
          </div>

          {errorText && <p className="text-sm text-destructive">{errorText}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => { setInitialized(null); onOpenChange(false) }}>
              Отмена
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {deal ? 'Сохранить' : 'Создать сделку'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

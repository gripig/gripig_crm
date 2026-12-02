'use client'

// Форма создания/редактирования лида (ТЗ §8.1): только обязательное название.

import { useEffect, useState } from 'react'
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
import type { LeadRow, LeadStatusRow } from '@/components/leads/lead-types'

const formSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название лида').max(200),
  clientName: z.string().trim().max(200).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().max(200).optional(),
  companyName: z.string().trim().max(200).optional(),
  comment: z.string().trim().max(2000).optional(),
  sourceId: z.string().optional(),
  statusId: z.string().optional(),
  responsibleId: z.string().optional(),
})

type FormValues = z.infer<typeof formSchema>

export function LeadFormDialog({
  open,
  lead,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  lead?: LeadRow
  onOpenChange: (open: boolean) => void
  onSaved?: (lead: { id: string }) => void
}) {
  const hasPerm = useHasPerm()
  const canReassign = hasPerm('leads', 'reassign')
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const { data: sources } = useSourceOptions()
  const { data: statusData } = useQuery({
    queryKey: ['lead-statuses'],
    queryFn: () => api<{ items: LeadStatusRow[] }>('/settings/lead-statuses'),
    enabled: open,
    staleTime: 30_000,
  })

  const [errorText, setErrorText] = useState<string | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      title: '',
      clientName: '',
      phone: '',
      email: '',
      companyName: '',
      comment: '',
      sourceId: '',
      statusId: '',
      responsibleId: '',
    },
  })

  useEffect(() => {
    if (open) {
      setErrorText(null)
      form.reset({
        title: lead?.title ?? '',
        clientName: lead?.clientName ?? '',
        phone: lead?.phone ?? '',
        email: lead?.email ?? '',
        companyName: lead?.companyName ?? '',
        comment: lead?.comment ?? '',
        sourceId: lead?.sourceId ?? '',
        statusId: lead?.statusId ?? '',
        responsibleId: lead?.responsibleId ?? '',
      })
    }
  }, [open, lead, form])

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = {
        ...values,
        phone: values.phone || null,
        email: values.email || null,
        companyName: values.companyName || null,
        comment: values.comment || null,
        sourceId: values.sourceId || null,
        statusId: values.statusId || undefined,
        responsibleId: values.responsibleId || undefined,
      }
      if (lead) {
        return api<LeadRow>(`/leads/${lead.id}`, { method: 'PATCH', body: payload })
      }
      return api<LeadRow>('/leads', { method: 'POST', body: payload })
    },
    onSuccess: (result) => {
      toast.success(lead ? 'Лид сохранён' : 'Лид создан')
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['lead'] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
      onOpenChange(false)
      onSaved?.(result)
    },
    onError: (error) => {
      const message = error instanceof ApiClientError ? error.message : 'Не удалось сохранить лид'
      setErrorText(message)
    },
  })

  const submit = form.handleSubmit((values) => {
    setErrorText(null)
    save.mutate(values)
  })

  const openStatuses = (statusData?.items ?? []).filter((s) => s.kind === 'OPEN')
  const responsibleOptions = (users?.items ?? []).filter(
    (u) => !lead || canReassign || u.id === lead.responsibleId,
  )
  const currentStatus = lead ? (statusData?.items ?? []).find((s) => s.id === lead.statusId) : null

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{lead ? 'Редактирование лида' : 'Новый лид'}</DialogTitle>
          <DialogDescription>
            Обязательное поле — название. Клиент может быть указан позже.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="lead-title">Название *</Label>
            <Input id="lead-title" placeholder="Заявка с сайта: доставка" {...form.register('title')} />
            {form.formState.errors.title && (
              <p className="text-xs text-destructive">{form.formState.errors.title.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="lead-clientName">Имя клиента</Label>
              <Input id="lead-clientName" placeholder="Иванов Пётр" {...form.register('clientName')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-phone">Телефон</Label>
              <Input id="lead-phone" placeholder="+7 912 345-67-89" {...form.register('phone')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-email">Email</Label>
              <Input id="lead-email" type="email" placeholder="client@company.ru" {...form.register('email')} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="lead-company">Компания</Label>
              <Input id="lead-company" placeholder="ООО «Ромашка»" {...form.register('companyName')} />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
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
              <Label>{lead ? 'Статус' : 'Статус (этап)'}</Label>
              {lead ? (
                // Редактирование: статус меняется на доске drag-and-drop, но выбор доступен тоже
                <Select
                  value={form.watch('statusId') || lead.statusId}
                  onValueChange={(value) => form.setValue('statusId', value)}
                >
                  <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {(statusData?.items ?? []).map((s) => (
                      <SelectItem key={s.id} value={s.id} disabled={lead.statusKind === 'CONVERTED' || s.kind === 'CONVERTED'}>
                        {s.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              ) : (
                <Select
                  value={form.watch('statusId') || 'initial'}
                  onValueChange={(value) => form.setValue('statusId', value === 'initial' ? '' : value)}
                >
                  <SelectTrigger className="w-full"><SelectValue placeholder="Первичный" /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="initial">Первичный ({openStatuses.find((s) => s.isInitial)?.name ?? 'первый'})</SelectItem>
                    {openStatuses.map((s) => (
                      <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>
            <div className="space-y-1.5">
              <Label>Ответственный</Label>
              <Select
                value={form.watch('responsibleId') || (lead ? lead.responsibleId : undefined)}
                disabled={!canReassign && !!lead}
                onValueChange={(value) => form.setValue('responsibleId', value)}
              >
                <SelectTrigger className="w-full"><SelectValue placeholder="Вы" /></SelectTrigger>
                <SelectContent>
                  {responsibleOptions.map((u) => (
                    <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!canReassign && !lead && (
                <p className="text-xs text-muted-foreground">Ответственный — вы. Назначать других может руководитель.</p>
              )}
            </div>
          </div>

          {currentStatus && lead?.statusKind === 'CONVERTED' && (
            <p className="text-xs text-amber-600">Лид конвертирован — статус и основные поля зафиксированы.</p>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="lead-comment">Комментарий</Label>
            <Textarea id="lead-comment" rows={3} {...form.register('comment')} />
          </div>

          {errorText && <p className="text-sm text-destructive">{errorText}</p>}

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Отмена
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
              {lead ? 'Сохранить' : 'Создать лид'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

'use client'

// Форма создания/редактирования дела (ТЗ §11): тип, время, напоминание, ответственный, связь с сущностью.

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
import { Badge } from '@/components/ui/badge'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm, useSession } from '@/hooks/use-session'
import { useUserOptions } from '@/components/contacts/reference-hooks'
import type { ActivityRow, ActivityTypeRow } from '@/components/activities/activity-types'
import { localInputToIso, orgToLocalInput } from '@/components/activities/activity-types'

const formSchema = z.object({
  title: z.string().trim().min(1, 'Укажите название дела').max(200),
  typeId: z.string().min(1, 'Укажите тип дела'),
  startLocal: z.string().min(1, 'Укажите дату и время начала'),
  endLocal: z.string().optional(),
  reminderLocal: z.string().optional(),
  responsibleId: z.string().optional(),
  description: z.string().trim().max(2000).optional(),
})

type FormValues = z.infer<typeof formSchema>

export interface ActivityLink {
  leadId?: string
  dealId?: string
  contactId?: string
  companyId?: string
}

const LINK_LABELS: Record<string, string> = {
  leadId: 'Лид',
  dealId: 'Сделка',
  contactId: 'Контакт',
  companyId: 'Компания',
}

export function ActivityFormDialog({
  open,
  activity,
  link,
  defaultStartIso,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  activity?: ActivityRow
  /** Фиксированная связь с сущностью (создание из карточки лида/сделки и т.д.) */
  link?: ActivityLink
  /** Предзаполнение времени начала (создание из календаря) — ISO UTC */
  defaultStartIso?: string
  onOpenChange: (open: boolean) => void
  onSaved?: (activity: ActivityRow) => void
}) {
  const hasPerm = useHasPerm()
  const { data: session } = useSession()
  const canReassign = hasPerm('activities', 'reassign')
  const timezone = session?.organization.timezone ?? 'UTC'
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const { data: typeData } = useQuery({
    queryKey: ['activity-types'],
    queryFn: () => api<{ items: ActivityTypeRow[] }>('/activity-types'),
    enabled: open,
    staleTime: 5 * 60_000,
  })

  const [errorText, setErrorText] = useState<string | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: { title: '', typeId: '', startLocal: '', endLocal: '', reminderLocal: '', description: '' },
  })

  useEffect(() => {
    if (!open) return
    setErrorText(null)
    if (activity) {
      form.reset({
        title: activity.title,
        typeId: activity.typeId,
        startLocal: orgToLocalInput(activity.startAt, timezone),
        endLocal: activity.endAt ? orgToLocalInput(activity.endAt, timezone) : '',
        reminderLocal: activity.reminderAt ? orgToLocalInput(activity.reminderAt, timezone) : '',
        responsibleId: activity.responsibleId,
        description: activity.description ?? '',
      })
    } else {
      // По умолчанию: ближайший ровный час в таймзоне организации или предзаполнение из календаря
      const baseIso = defaultStartIso ?? new Date().toISOString()
      const nowLocal = orgToLocalInput(baseIso, timezone)
      const [d, t] = nowLocal.split('T')
      const hour = Number(t.slice(0, 2))
      const next = defaultStartIso ? `${d}T${t}` : `${d}T${String((hour + 1) % 24).padStart(2, '0')}:00`
      form.reset({
        title: '',
        typeId: '',
        startLocal: next,
        endLocal: '',
        reminderLocal: '',
        responsibleId: session?.user.id ?? '',
        description: '',
      })
    }
  }, [open, activity, defaultStartIso])

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const startAt = localInputToIso(values.startLocal, timezone)
      const payload = {
        title: values.title,
        typeId: values.typeId,
        description: values.description || null,
        startAt,
        endAt: values.endLocal ? localInputToIso(values.endLocal, timezone) : null,
        reminderAt: values.reminderLocal ? localInputToIso(values.reminderLocal, timezone) : null,
        responsibleId: values.responsibleId || undefined,
        ...(activity ? {} : link ?? {}),
      }
      if (activity) {
        return api<ActivityRow>(`/activities/${activity.id}`, { method: 'PATCH', body: payload })
      }
      return api<ActivityRow>('/activities', { method: 'POST', body: payload })
    },
    onSuccess: (result) => {
      toast.success(activity ? 'Дело сохранено' : 'Дело создано')
      queryClient.invalidateQueries({ queryKey: ['activities'] })
      queryClient.invalidateQueries({ queryKey: ['calendar'] })
      queryClient.invalidateQueries({ queryKey: ['calendar-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['lead'] })
      queryClient.invalidateQueries({ queryKey: ['deal'] })
      onOpenChange(false)
      onSaved?.(result)
    },
    onError: (error) => {
      const message = error instanceof ApiClientError ? error.message : 'Не удалось сохранить дело'
      setErrorText(message)
    },
  })

  const submit = form.handleSubmit((values) => {
    setErrorText(null)
    save.mutate(values)
  })

  const linkEntries = Object.entries(link ?? {}).filter(([, id]) => !!id) as [string, string][]
  const responsibleOptions = (users?.items ?? []).filter(
    (u) => !activity || canReassign || u.id === activity.responsibleId,
  )
  const canEditTime = !activity || activity.status === 'PLANNED' || activity.status === 'IN_PROGRESS'

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{activity ? 'Редактирование дела' : 'Новое дело'}</DialogTitle>
          <DialogDescription>
            Время задаётся в таймзоне организации ({timezone}).
          </DialogDescription>
        </DialogHeader>
        {form.formState.isSubmitted && errorText && (
          <div className="rounded-md bg-destructive/10 text-destructive text-sm px-3 py-2">{errorText}</div>
        )}
        <form onSubmit={submit} className="space-y-4">
          {linkEntries.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {linkEntries.map(([key, id]) => (
                <Badge key={key} variant="secondary" title={id}>
                  {LINK_LABELS[key]} привязан
                </Badge>
              ))}
            </div>
          )}

          <div className="space-y-1.5">
            <Label htmlFor="activity-title">Название *</Label>
            <Input id="activity-title" placeholder="Позвонить клиенту" {...form.register('title')} />
            {form.formState.errors.title && (
              <p className="text-xs text-destructive">{form.formState.errors.title.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="activity-type">Тип дела *</Label>
              <Select
                value={form.watch('typeId')}
                onValueChange={(v) => form.setValue('typeId', v, { shouldValidate: true })}
              >
                <SelectTrigger id="activity-type">
                  <SelectValue placeholder="Выберите тип" />
                </SelectTrigger>
                <SelectContent>
                  {(typeData?.items ?? []).map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {form.formState.errors.typeId && (
                <p className="text-xs text-destructive">{form.formState.errors.typeId.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="activity-responsible">Ответственный</Label>
              <Select
                value={form.watch('responsibleId') ?? ''}
                onValueChange={(v) => form.setValue('responsibleId', v)}
                disabled={!canReassign && !!activity && activity.responsibleId !== session?.user.id}
              >
                <SelectTrigger id="activity-responsible">
                  <SelectValue placeholder="Я" />
                </SelectTrigger>
                <SelectContent>
                  {responsibleOptions.map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {!canReassign && <p className="text-xs text-muted-foreground">Смена ответственного — по праву «Переназначить»</p>}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="activity-start">Начало *</Label>
              <Input
                id="activity-start"
                type="datetime-local"
                disabled={!canEditTime}
                {...form.register('startLocal')}
              />
              {form.formState.errors.startLocal && (
                <p className="text-xs text-destructive">{form.formState.errors.startLocal.message}</p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="activity-end">Окончание</Label>
              <Input id="activity-end" type="datetime-local" disabled={!canEditTime} {...form.register('endLocal')} />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="activity-reminder">Напоминание</Label>
            <Input id="activity-reminder" type="datetime-local" disabled={!canEditTime} {...form.register('reminderLocal')} />
            <p className="text-xs text-muted-foreground">
              В момент напоминания придёт уведомление. Оставьте пустым, чтобы не напоминать.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="activity-description">Описание</Label>
            <Textarea id="activity-description" rows={3} placeholder="Что нужно сделать" {...form.register('description')} />
          </div>

          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)} disabled={save.isPending}>
              Отмена
            </Button>
            <Button type="submit" disabled={save.isPending}>
              {save.isPending && <Loader2 className="h-4 w-4 mr-1 animate-spin" />}
              {activity ? 'Сохранить' : 'Создать дело'}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}

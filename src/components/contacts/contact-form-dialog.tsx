'use client'

// Диалог создания/редактирования контакта с предупреждением о возможных дублях (ТЗ §6).

import { useEffect, useMemo, useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { AlertTriangle, Loader2 } from 'lucide-react'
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
import { useSourceOptions, useUserOptions, useCompanyOptions } from '@/components/contacts/reference-hooks'

const formSchema = z.object({
  lastName: z.string().trim().max(100).optional(),
  firstName: z.string().trim().min(1, 'Укажите имя').max(100),
  middleName: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().max(200).optional(),
  companyId: z.string().optional(),
  position: z.string().trim().max(200).optional(),
  comment: z.string().trim().max(2000).optional(),
  sourceId: z.string().optional(),
  responsibleId: z.string().optional(),
})

type FormValues = z.infer<typeof formSchema>

interface DuplicateMatch {
  id: string
  name: string
  phone: string | null
  email: string | null
  companyName: string | null
  matchedBy: string
}

export interface ContactFormData {
  id: string
  firstName: string
  lastName: string | null
  middleName: string | null
  phone: string | null
  email: string | null
  companyId: string | null
  position: string | null
  comment: string | null
  sourceId: string | null
  responsibleId: string
}

export function ContactFormDialog({
  open,
  contact,
  defaultCompanyId,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  contact?: ContactFormData
  defaultCompanyId?: string
  onOpenChange: (open: boolean) => void
  onSaved?: (contact: { id: string }) => void
}) {
  const hasPerm = useHasPerm()
  const canReassign = hasPerm('contacts', 'reassign')
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const { data: sources } = useSourceOptions()
  const { data: companies } = useCompanyOptions('')
  const [duplicateWarning, setDuplicateWarning] = useState<DuplicateMatch[] | null>(null)
  const [pendingValues, setPendingValues] = useState<FormValues | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      lastName: '',
      firstName: '',
      middleName: '',
      phone: '',
      email: '',
      companyId: '',
      position: '',
      comment: '',
      sourceId: '',
      responsibleId: '',
    },
  })

  useEffect(() => {
    if (open) {
      form.reset({
        lastName: contact?.lastName ?? '',
        firstName: contact?.firstName ?? '',
        middleName: contact?.middleName ?? '',
        phone: contact?.phone ?? '',
        email: contact?.email ?? '',
        companyId: contact?.companyId ?? defaultCompanyId ?? '',
        position: contact?.position ?? '',
        comment: contact?.comment ?? '',
        sourceId: contact?.sourceId ?? '',
        responsibleId: contact?.responsibleId ?? '',
      })
      setDuplicateWarning(null)
      setPendingValues(null)
    }
  }, [open, contact, defaultCompanyId, form])

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = {
        ...values,
        phone: values.phone || null,
        email: values.email || null,
        companyId: values.companyId || null,
        sourceId: values.sourceId || null,
        responsibleId: values.responsibleId || undefined,
      }
      if (contact) {
        return api<{ id: string }>(`/contacts/${contact.id}`, { method: 'PATCH', body: payload })
      }
      return api<{ id: string }>('/contacts', { method: 'POST', body: payload })
    },
    onSuccess: (result) => {
      toast.success(contact ? 'Контакт сохранён' : 'Контакт создан')
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
      queryClient.invalidateQueries({ queryKey: ['contact'] })
      onOpenChange(false)
      onSaved?.(result)
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось сохранить контакт')
    },
  })

  async function checkDuplicates(values: FormValues): Promise<DuplicateMatch[]> {
    const query: Record<string, string> = {}
    if (values.phone) query.phone = values.phone
    if (values.email) query.email = values.email
    if (values.firstName) query.firstName = values.firstName
    if (values.lastName) query.lastName = values.lastName
    if (contact) query.excludeId = contact.id
    if (!Object.keys(query).length) return []
    try {
      const result = await api<{ duplicates: DuplicateMatch[] }>('/contacts/duplicates', { query })
      return result.duplicates ?? []
    } catch {
      return []
    }
  }

  const submit = form.handleSubmit(async (values) => {
    if (!contact) {
      const matches = await checkDuplicates(values)
      if (matches.length) {
        setPendingValues(values)
        setDuplicateWarning(matches)
        return
      }
    }
    save.mutate(values)
  })

  const forceCreate = () => {
    setDuplicateWarning(null)
    if (pendingValues) save.mutate(pendingValues)
  }

  const responsibleOptions = useMemo(() => {
    const all = users?.items ?? []
    if (contact && !canReassign) {
      // Без права reassign видно только текущее значение
      return all.filter((u) => u.id === contact.responsibleId)
    }
    return all
  }, [users, canReassign, contact])

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{contact ? 'Редактирование контакта' : 'Новый контакт'}</DialogTitle>
            <DialogDescription>
              Обязательное поле только «Имя» — остальное можно заполнить позже.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="contact-lastName">Фамилия</Label>
                <Input id="contact-lastName" placeholder="Иванов" {...form.register('lastName')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-firstName">Имя *</Label>
                <Input id="contact-firstName" placeholder="Иван" {...form.register('firstName')} />
                {form.formState.errors.firstName && (
                  <p className="text-xs text-destructive">{form.formState.errors.firstName.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-middleName">Отчество</Label>
                <Input id="contact-middleName" placeholder="Иванович" {...form.register('middleName')} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="contact-phone">Телефон</Label>
                <Input id="contact-phone" placeholder="+7 912 345-67-89" {...form.register('phone')} />
                {form.formState.errors.phone === undefined && null}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-email">Email</Label>
                <Input id="contact-email" type="email" placeholder="ivan@company.ru" {...form.register('email')} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Компания</Label>
                <Select
                  value={form.watch('companyId') || 'none'}
                  onValueChange={(value) => form.setValue('companyId', value === 'none' ? '' : value)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Без компании" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">Без компании</SelectItem>
                    {(companies ?? []).map((c) => (
                      <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="contact-position">Должность</Label>
                <Input id="contact-position" placeholder="Менеджер по продажам" {...form.register('position')} />
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label>Источник</Label>
                <Select
                  value={form.watch('sourceId') || 'none'}
                  onValueChange={(value) => form.setValue('sourceId', value === 'none' ? '' : value)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Не указан" />
                  </SelectTrigger>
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
                  value={form.watch('responsibleId') || (contact ? contact.responsibleId : undefined)}
                  disabled={!canReassign && !!contact}
                  onValueChange={(value) => form.setValue('responsibleId', value)}
                >
                  <SelectTrigger className="w-full">
                    <SelectValue placeholder="Вы" />
                  </SelectTrigger>
                  <SelectContent>
                    {responsibleOptions.map((u) => (
                      <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                {!canReassign && !contact && (
                  <p className="text-xs text-muted-foreground">Ответственный — вы. Назначать других может руководитель.</p>
                )}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contact-comment">Комментарий</Label>
              <Textarea id="contact-comment" rows={3} {...form.register('comment')} />
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {contact ? 'Сохранить' : 'Создать контакт'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!duplicateWarning} onOpenChange={(open) => !open && setDuplicateWarning(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2">
              <AlertTriangle className="h-5 w-5 text-amber-500" />
              Возможные дубликаты
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>Найдены похожие контакты. Возможно, этот человек уже есть в базе:</p>
                <ul className="text-sm space-y-1">
                  {duplicateWarning?.map((d) => (
                    <li key={d.id} className="rounded border p-2">
                      <span className="font-medium">{d.name}</span>
                      {d.companyName && <span className="text-muted-foreground"> · {d.companyName}</span>}
                      <div className="text-xs text-muted-foreground">
                        {[d.phone, d.email].filter(Boolean).join(', ') || '—'} · совпадение: {d.matchedBy}
                      </div>
                    </li>
                  ))}
                </ul>
                <p>Всё равно создать новый контакт?</p>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction onClick={forceCreate}>Всё равно создать</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}

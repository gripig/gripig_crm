'use client'

// Диалог создания/редактирования компании с предупреждением о дублях (ТЗ §7).

import { useEffect, useState } from 'react'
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
import { useUserOptions } from '@/components/contacts/reference-hooks'

const formSchema = z.object({
  name: z.string().trim().min(2, 'Укажите название компании').max(200),
  inn: z.string().trim().max(12).optional(),
  phone: z.string().trim().max(50).optional(),
  email: z.string().trim().max(200).optional(),
  website: z.string().trim().max(200).optional(),
  legalAddress: z.string().trim().max(500).optional(),
  physicalAddress: z.string().trim().max(500).optional(),
  comment: z.string().trim().max(2000).optional(),
  responsibleId: z.string().optional(),
})

type FormValues = z.infer<typeof formSchema>

interface CompanyDuplicate {
  id: string
  name: string
  inn: string | null
  responsibleName: string
  reasons: string[]
}

export interface CompanyFormData {
  id: string
  name: string
  inn: string | null
  phone: string | null
  email: string | null
  website: string | null
  legalAddress: string | null
  physicalAddress: string | null
  comment: string | null
  responsibleId: string
}

export function CompanyFormDialog({
  open,
  company,
  onOpenChange,
  onSaved,
}: {
  open: boolean
  company?: CompanyFormData
  onOpenChange: (open: boolean) => void
  onSaved?: (company: { id: string }) => void
}) {
  const hasPerm = useHasPerm()
  const canReassign = hasPerm('companies', 'reassign')
  const queryClient = useQueryClient()
  const { data: users } = useUserOptions()
  const [duplicateWarning, setDuplicateWarning] = useState<CompanyDuplicate[] | null>(null)
  const [pendingValues, setPendingValues] = useState<FormValues | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      name: '',
      inn: '',
      phone: '',
      email: '',
      website: '',
      legalAddress: '',
      physicalAddress: '',
      comment: '',
      responsibleId: '',
    },
  })

  useEffect(() => {
    if (open) {
      form.reset({
        name: company?.name ?? '',
        inn: company?.inn ?? '',
        phone: company?.phone ?? '',
        email: company?.email ?? '',
        website: company?.website ?? '',
        legalAddress: company?.legalAddress ?? '',
        physicalAddress: company?.physicalAddress ?? '',
        comment: company?.comment ?? '',
        responsibleId: company?.responsibleId ?? '',
      })
      setDuplicateWarning(null)
      setPendingValues(null)
    }
  }, [open, company, form])

  const save = useMutation({
    mutationFn: async (values: FormValues) => {
      const payload = {
        ...values,
        inn: values.inn || null,
        phone: values.phone || null,
        email: values.email || null,
        website: values.website || null,
        legalAddress: values.legalAddress || null,
        physicalAddress: values.physicalAddress || null,
        comment: values.comment || null,
        responsibleId: values.responsibleId || undefined,
      }
      if (company) {
        return api<{ id: string }>(`/companies/${company.id}`, { method: 'PATCH', body: payload })
      }
      return api<{ id: string }>('/companies', { method: 'POST', body: payload })
    },
    onSuccess: (result) => {
      toast.success(company ? 'Компания сохранена' : 'Компания создана')
      queryClient.invalidateQueries({ queryKey: ['companies'] })
      queryClient.invalidateQueries({ queryKey: ['company'] })
      queryClient.invalidateQueries({ queryKey: ['company-options'] })
      onOpenChange(false)
      onSaved?.(result)
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось сохранить компанию')
    },
  })

  async function checkDuplicates(values: FormValues): Promise<CompanyDuplicate[]> {
    if (!values.name && !values.inn) return []
    const query: Record<string, string> = {}
    if (values.name) query.name = values.name
    if (values.inn) query.inn = values.inn
    if (company) query.excludeId = company.id
    try {
      const result = await api<{ duplicates: CompanyDuplicate[] }>('/companies/duplicates', { query })
      return result.duplicates ?? []
    } catch {
      return []
    }
  }

  const submit = form.handleSubmit(async (values) => {
    if (!company) {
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

  const responsibleOptions = (users?.items ?? []).filter(
    (u) => !company || canReassign || u.id === company.responsibleId,
  )

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{company ? 'Редактирование компании' : 'Новая компания'}</DialogTitle>
            <DialogDescription>
              Обязательное поле — название. ИНН помогает защититься от дублей.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="company-name">Название *</Label>
                <Input id="company-name" placeholder='ООО «Ромашка»' {...form.register('name')} />
                {form.formState.errors.name && (
                  <p className="text-xs text-destructive">{form.formState.errors.name.message}</p>
                )}
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="company-inn">ИНН</Label>
                <Input id="company-inn" inputMode="numeric" placeholder="7701234567" {...form.register('inn')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="company-phone">Телефон</Label>
                <Input id="company-phone" placeholder="+7 495 111-22-33" {...form.register('phone')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="company-email">Email</Label>
                <Input id="company-email" type="email" placeholder="info@company.ru" {...form.register('email')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="company-website">Сайт</Label>
                <Input id="company-website" placeholder="company.ru" {...form.register('website')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="company-legal">Юридический адрес</Label>
                <Input id="company-legal" placeholder="г. Москва, ул. Ленина, д. 1" {...form.register('legalAddress')} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="company-physical">Фактический адрес</Label>
                <Input id="company-physical" placeholder="г. Москва, ул. Ленина, д. 1" {...form.register('physicalAddress')} />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label>Ответственный</Label>
                <Select
                  value={form.watch('responsibleId') || (company ? company.responsibleId : undefined)}
                  disabled={!canReassign && !!company}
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
                {!canReassign && !company && (
                  <p className="text-xs text-muted-foreground">Ответственный — вы. Назначать других может руководитель.</p>
                )}
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="company-comment">Комментарий</Label>
                <Textarea id="company-comment" rows={3} {...form.register('comment')} />
              </div>
            </div>

            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
                Отмена
              </Button>
              <Button type="submit" disabled={save.isPending}>
                {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
                {company ? 'Сохранить' : 'Создать компанию'}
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
              Похожие компании уже есть
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2">
                <p>Проверьте — возможно, компания уже заведена:</p>
                <ul className="text-sm space-y-1">
                  {duplicateWarning?.map((d) => (
                    <li key={d.id} className="rounded border p-2">
                      <span className="font-medium">{d.name}</span>
                      {d.inn && <span className="text-muted-foreground"> · ИНН {d.inn}</span>}
                      <div className="text-xs text-muted-foreground">
                        Ответственный: {d.responsibleName} · совпадение: {d.reasons.join(', ')}
                      </div>
                    </li>
                  ))}
                </ul>
                <p>Всё равно создать новую компанию?</p>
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

'use client'

import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useMutation, useQuery } from '@tanstack/react-query'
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
import { Checkbox } from '@/components/ui/checkbox'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api, ApiClientError } from '@/lib/api-client'
import type { UserRow } from '@/components/settings/users-view'

const formSchema = z.object({
  email: z.string().trim().min(1, 'Укажите email'),
  lastName: z.string().trim().max(100).optional(),
  firstName: z.string().trim().min(1, 'Укажите имя').max(100),
  middleName: z.string().trim().max(100).optional(),
  phone: z.string().trim().max(50).optional(),
  password: z.string().max(128).optional(),
})

type FormValues = z.infer<typeof formSchema>

interface RoleOption {
  id: string
  name: string
}
interface DepartmentOption {
  id: string
  name: string
}

export function UserFormDialog({
  open,
  user,
  onOpenChange,
  onCreated,
}: {
  open: boolean
  user?: UserRow
  onOpenChange: (open: boolean) => void
  onCreated: (generatedPassword: string | undefined, email: string) => void
}) {
  const rolesQuery = useQuery({
    queryKey: ['roles-options'],
    queryFn: () => api<RoleOption[]>('/roles'),
    enabled: open,
  })
  const departmentsQuery = useQuery({
    queryKey: ['departments-options'],
    queryFn: () => api<DepartmentOption[]>('/departments'),
    enabled: open,
  })

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg max-h-[90vh] overflow-y-auto">
        {open && rolesQuery.data && departmentsQuery.data !== undefined && (
          <UserForm
            key={user?.id ?? 'new'}
            user={user}
            roles={rolesQuery.data}
            departments={departmentsQuery.data}
            onCreated={onCreated}
            onClose={() => onOpenChange(false)}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function UserForm({
  user,
  roles,
  departments,
  onCreated,
  onClose,
}: {
  user?: UserRow
  roles: RoleOption[]
  departments: DepartmentOption[]
  onCreated: (generatedPassword: string | undefined, email: string) => void
  onClose: () => void
}) {
  const [roleIds, setRoleIds] = useState<string[]>(user?.roles.map((r) => r.id) ?? [])
  const [departmentId, setDepartmentId] = useState<string>(user?.departmentId ?? '')
  const [serverError, setServerError] = useState<string | null>(null)

  const form = useForm<FormValues>({
    resolver: zodResolver(formSchema),
    defaultValues: {
      email: user?.email ?? '',
      firstName: user?.firstName ?? '',
      lastName: user?.lastName ?? '',
      middleName: user?.middleName ?? '',
      phone: user?.phone ?? '',
      password: '',
    },
  })

  const saveMutation = useMutation({
    mutationFn: (values: FormValues) => {
      if (user) {
        return api<{ user: UserRow }>(`/users/${user.id}`, {
          method: 'PATCH',
          body: {
            firstName: values.firstName,
            lastName: values.lastName || null,
            middleName: values.middleName || null,
            phone: values.phone || null,
            departmentId: departmentId || null,
          },
        })
      }
      return api<{ user: UserRow; generatedPassword?: string }>('/users', {
        method: 'POST',
        body: {
          email: values.email,
          firstName: values.firstName,
          lastName: values.lastName || null,
          middleName: values.middleName || null,
          phone: values.phone || null,
          departmentId: departmentId || null,
          roleIds,
          password: values.password || undefined,
        },
      })
    },
    onSuccess: (raw) => {
      const result = raw as { user: UserRow; generatedPassword?: string }
      toast.success(user ? 'Изменения сохранены' : 'Пользователь создан')
      onCreated(result.generatedPassword, user?.email ?? result.user.email)
    },
    onError: (error) => setServerError(error instanceof ApiClientError ? error.message : 'Не удалось сохранить'),
  })

  function submit(values: FormValues) {
    setServerError(null)
    saveMutation.mutate(values)
  }

  return (
    <>
      <DialogHeader>
        <DialogTitle>{user ? 'Редактирование пользователя' : 'Новый пользователь'}</DialogTitle>
        <DialogDescription>
          {user
            ? 'Обновите данные сотрудника. Роли меняются здесь же.'
            : 'Создайте учётную запись сотрудника. Если не указать пароль, он будет сгенерирован автоматически.'}
        </DialogDescription>
      </DialogHeader>
      <form onSubmit={form.handleSubmit(submit)} className="space-y-4">
        {!user && (
          <div className="space-y-2">
            <Label htmlFor="email">Email</Label>
            <Input id="email" type="email" {...form.register('email')} />
            {form.formState.errors.email && (
              <p className="text-sm text-destructive">{form.formState.errors.email.message}</p>
            )}
          </div>
        )}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="space-y-2">
            <Label htmlFor="lastName">Фамилия</Label>
            <Input id="lastName" {...form.register('lastName')} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="firstName">Имя</Label>
            <Input id="firstName" {...form.register('firstName')} />
            {form.formState.errors.firstName && (
              <p className="text-sm text-destructive">{form.formState.errors.firstName.message}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="middleName">Отчество</Label>
            <Input id="middleName" {...form.register('middleName')} />
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label htmlFor="phone">Телефон</Label>
            <Input id="phone" placeholder="+7 ..." {...form.register('phone')} />
          </div>
          <div className="space-y-2">
            <Label>Отдел</Label>
            <Select value={departmentId} onValueChange={setDepartmentId}>
              <SelectTrigger>
                <SelectValue placeholder="Не выбран" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value=" ">Без отдела</SelectItem>
                {departments.map((d) => (
                  <SelectItem key={d.id} value={d.id}>
                    {d.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        {!user && (
          <div className="space-y-2">
            <Label htmlFor="password">Пароль</Label>
            <Input id="password" type="text" placeholder="Оставьте пустым — сгенерируем" {...form.register('password')} />
          </div>
        )}
        <div className="space-y-2">
          <Label>Роли</Label>
          <div className="rounded-md border p-3 space-y-2 max-h-40 overflow-y-auto">
            {roles.length === 0 && (
              <p className="text-xs text-muted-foreground">Ролей пока нет — пользователь получит доступ после назначения прав.</p>
            )}
            {roles.map((role) => (
              <label key={role.id} className="flex items-center gap-2 text-sm cursor-pointer">
                <Checkbox
                  checked={roleIds.includes(role.id)}
                  onCheckedChange={(checked) =>
                    setRoleIds(checked ? [...roleIds, role.id] : roleIds.filter((id) => id !== role.id))
                  }
                />
                {role.name}
              </label>
            ))}
            {!user?.isSuperAdmin && roleIds.length === 0 && roles.length > 0 && (
              <p className="text-xs text-muted-foreground">Без роли пользователь увидит только свой рабочий стол.</p>
            )}
          </div>
        </div>
        {serverError && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {serverError}
          </div>
        )}
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>
            Отмена
          </Button>
          <Button type="submit" disabled={saveMutation.isPending} className="gap-2">
            {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Сохранить
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

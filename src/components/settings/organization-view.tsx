'use client'

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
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
import { useHasPerm } from '@/hooks/use-session'
import { useUserOptions } from '@/components/contacts/reference-hooks'

interface OrganizationInfo {
  id: string
  name: string
  timezone: string
  locale: string
  currencyDefault: string
  leadDistributionMode: string
  defaultResponsibleId: string | null
  defaultResponsibleName: string | null
  createdAt: string
}

const TIMEZONES = [
  'Asia/Yekaterinburg',
  'Europe/Moscow',
  'Europe/Kaliningrad',
  'Europe/Samara',
  'Asia/Omsk',
  'Asia/Novosibirsk',
  'Asia/Krasnoyarsk',
  'Asia/Irkutsk',
  'Asia/Vladivostok',
  'Asia/Kamchatka',
  'Europe/Berlin',
  'Asia/Almaty',
  'Asia/Tashkent',
  'UTC',
]

const CURRENCIES = [
  { code: 'RUB', label: 'Российский рубль (₽)' },
  { code: 'USD', label: 'Доллар США ($)' },
  { code: 'EUR', label: 'Евро (€)' },
  { code: 'KZT', label: 'Тенге (₸)' },
  { code: 'BYN', label: 'Белорусский рубль' },
  { code: 'CNY', label: 'Юань (¥)' },
]

export function OrganizationView() {
  const hasPerm = useHasPerm()
  const canManage = hasPerm('settings', 'manage')
  const orgQuery = useQuery({
    queryKey: ['organization'],
    queryFn: () => api<OrganizationInfo>('/settings/organization'),
  })

  return (
    <div className="max-w-2xl space-y-4">
      {orgQuery.isLoading && (
        <Card>
          <CardContent className="p-6 space-y-3">
            <div className="h-6 w-64 bg-muted rounded animate-pulse" />
            <div className="h-6 w-full bg-muted rounded animate-pulse" />
            <div className="h-6 w-full bg-muted rounded animate-pulse" />
          </CardContent>
        </Card>
      )}
      {orgQuery.data && (
        <OrganizationForm key={orgQuery.data.id} initial={orgQuery.data} canManage={canManage} />
      )}
    </div>
  )
}

function OrganizationForm({ initial, canManage }: { initial: OrganizationInfo; canManage: boolean }) {
  const queryClient = useQueryClient()
  const [name, setName] = useState(initial.name)
  const [timezone, setTimezone] = useState(initial.timezone)
  const [currency, setCurrency] = useState(initial.currencyDefault)
  const [distributionMode, setDistributionMode] = useState(initial.leadDistributionMode)
  const [defaultResponsibleId, setDefaultResponsibleId] = useState(initial.defaultResponsibleId ?? '')
  const [error, setError] = useState<string | null>(null)
  const { data: users } = useUserOptions()

  const saveMutation = useMutation({
    mutationFn: () =>
      api<OrganizationInfo>('/settings/organization', {
        method: 'PUT',
        body: {
          name,
          timezone,
          currencyDefault: currency,
          leadDistributionMode: distributionMode,
          defaultResponsibleId: distributionMode === 'FIXED_USER' ? defaultResponsibleId || null : null,
        },
      }),
    onSuccess: () => {
      toast.success('Настройки организации сохранены')
      queryClient.invalidateQueries({ queryKey: ['organization'] })
      queryClient.invalidateQueries({ queryKey: ['me'] })
    },
    onError: (err) => setError(err instanceof ApiClientError ? err.message : 'Не удалось сохранить настройки'),
  })

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Основные настройки</CardTitle>
        <CardDescription>
          Название отображается в интерфейсе. Часовой пояс используется в календаре и напоминаниях.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="org-name">Название организации</Label>
          <Input id="org-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!canManage} />
        </div>
        <div className="space-y-2">
          <Label>Часовой пояс</Label>
          <Select value={timezone} onValueChange={setTimezone} disabled={!canManage}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TIMEZONES.map((tz) => (
                <SelectItem key={tz} value={tz}>
                  {tz}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label>Валюта по умолчанию</Label>
          <Select value={currency} onValueChange={setCurrency} disabled={!canManage}>
            <SelectTrigger>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {CURRENCIES.map((item) => (
                <SelectItem key={item.code} value={item.code}>
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="space-y-3 rounded-lg border p-4">
          <div>
            <div className="text-sm font-medium">Распределение лидов с сайта (ТЗ §14)</div>
            <p className="text-xs text-muted-foreground mt-0.5">
              Режим применяется, если для источника нет отдельного правила (см. раздел «Интеграции»).
            </p>
          </div>
          <div className="space-y-2">
            <Label>Режим</Label>
            <Select value={distributionMode} onValueChange={setDistributionMode} disabled={!canManage}>
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="ROUND_ROBIN">По очереди между сотрудниками</SelectItem>
                <SelectItem value="FIXED_USER">На конкретного сотрудника</SelectItem>
                <SelectItem value="MANUAL">Вручную (без ответственного)</SelectItem>
              </SelectContent>
            </Select>
          </div>
          {distributionMode === 'FIXED_USER' && (
            <div className="space-y-2">
              <Label>Ответственный по умолчанию</Label>
              <Select value={defaultResponsibleId} onValueChange={setDefaultResponsibleId} disabled={!canManage}>
                <SelectTrigger>
                  <SelectValue placeholder="Выберите сотрудника" />
                </SelectTrigger>
                <SelectContent>
                  {(users?.items ?? []).map((u) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          {distributionMode === 'MANUAL' && (
            <p className="text-xs text-muted-foreground">
              Лиды поступают без ответственного — их разбирают вручную из раздела «Лиды».
            </p>
          )}
        </div>
        {error && (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </div>
        )}
        {canManage && (
          <Button
            onClick={() => saveMutation.mutate()}
            disabled={
              saveMutation.isPending ||
              !name.trim() ||
              (distributionMode === 'FIXED_USER' && !defaultResponsibleId)
            }
            className="gap-2"
          >
            {saveMutation.isPending && <Loader2 className="h-4 w-4 animate-spin" />}
            Сохранить
          </Button>
        )}
      </CardContent>
    </Card>
  )
}

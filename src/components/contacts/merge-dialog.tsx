'use client'

// Объединение дублей контактов (ТЗ §6): поиск второго контакта и выбор основного.

import { useEffect, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { Loader2, Search, Merge, ArrowRight } from 'lucide-react'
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
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
import { api, ApiClientError } from '@/lib/api-client'
import { useDebounce } from '@reactuses/core'

interface MergeContactInfo {
  id: string
  firstName?: string
  lastName?: string | null
  name?: string
  phone: string | null
  email: string | null
  companyName: string | null
  position?: string | null
  responsibleName?: string
  createdAt?: string
}

function displayName(c: Pick<MergeContactInfo, 'name' | 'firstName' | 'lastName'>): string {
  if (c.name) return c.name
  return [c.lastName, c.firstName].filter(Boolean).join(' ')
}

export function MergeDialog({
  open,
  contact,
  onOpenChange,
  onMerged,
}: {
  open: boolean
  contact: MergeContactInfo
  onOpenChange: (open: boolean) => void
  onMerged?: (primaryId: string) => void
}) {
  const queryClient = useQueryClient()
  const [search, setSearch] = useState('')
  const [searchInput, setSearchInput] = useState('')
  const [primaryId, setPrimaryId] = useState(contact.id)
  const [mergedId, setMergedId] = useState<string | null>(null)

  const debouncedSearch = useDebounce(searchInput, 350)

  useEffect(() => {
    if (open) {
      setSearch('')
      setSearchInput('')
      setPrimaryId(contact.id)
      setMergedId(null)
    }
  }, [open, contact.id])

  useEffect(() => {
    setSearch(debouncedSearch.trim())
  }, [debouncedSearch])

  const candidates = useQuery({
    queryKey: ['merge-candidates', search],
    queryFn: () =>
      api<{ items: MergeContactInfo[] }>('/contacts', {
        query: { pageSize: 8, q: search || undefined },
      }),
    enabled: open,
    select: (data) => data.items.filter((c) => c.id !== contact.id),
  })

  const merge = useMutation({
    mutationFn: (ids: { primaryId: string; mergedId: string }) =>
      api<{ primary: { id: string; firstName: string; lastName: string | null } }>('/contacts/merge', { method: 'POST', body: ids }),
    onSuccess: (result) => {
      const primaryName = [result.primary.lastName, result.primary.firstName].filter(Boolean).join(' ')
      toast.success(`Контакты объединены. Остался: ${primaryName}`)
      queryClient.invalidateQueries({ queryKey: ['contacts'] })
      queryClient.invalidateQueries({ queryKey: ['contact'] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
      onOpenChange(false)
      onMerged?.(result.primary.id)
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось объединить контакты')
    },
  })

  const primary = primaryId === contact.id ? contact : candidates.data?.find((c) => c.id === primaryId)
  const merged = mergedId === contact.id ? contact : candidates.data?.find((c) => c.id === mergedId)

  function contactSummary(c?: MergeContactInfo | null) {
    if (!c) return '—'
    return [c.phone, c.email].filter(Boolean).join(', ') || 'Контактов нет'
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Merge className="h-5 w-5" />
            Объединение дублей
          </DialogTitle>
          <DialogDescription>
            Выберите второй контакт и укажите, какой из них останется. Пустые поля основного контакта
            заполнятся данными объединяемого, связанные лиды и сделки перенесутся.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4">
          <div className="relative">
            <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-8"
              placeholder="Найти контакт для объединения (ФИО, телефон, email)"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>

          <div className="max-h-56 overflow-y-auto rounded-lg border divide-y">
            {candidates.isLoading ? (
              <div className="p-3 space-y-2">
                <Skeleton className="h-4 w-full" />
                <Skeleton className="h-4 w-2/3" />
              </div>
            ) : candidates.data?.length ? (
              candidates.data.map((c) => (
                <button
                  key={c.id}
                  className={`flex w-full items-center justify-between p-3 text-left text-sm hover:bg-accent/50 ${
                    mergedId === c.id ? 'bg-accent' : ''
                  }`}
                  onClick={() => {
                    if (mergedId === c.id) {
                      setMergedId(null)
                    } else {
                      setMergedId(c.id)
                      setPrimaryId(contact.id)
                    }
                  }}
                >
                  <div>
                    <div className="font-medium">{displayName(c)}</div>
                    <div className="text-xs text-muted-foreground">{contactSummary(c)}</div>
                  </div>
                  {mergedId === c.id && <span className="text-xs text-muted-foreground">выбран</span>}
                </button>
              ))
            ) : (
              <div className="p-3 text-sm text-muted-foreground">
                {search ? 'Ничего не найдено' : 'Начните вводить ФИО, телефон или email'}
              </div>
            )}
          </div>

          {mergedId && primary && merged && (
            <RadioGroup value={primaryId} onValueChange={setPrimaryId} className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {[
                { id: contact.id, data: contact, label: 'Текущий контакт' },
                { id: mergedId, data: merged, label: 'Найденный контакт' },
              ].map((option) => (
                <Label
                  key={option.id}
                  htmlFor={`primary-${option.id}`}
                  className={`flex flex-col gap-1 rounded-lg border p-3 cursor-pointer ${
                    primaryId === option.id ? 'border-primary bg-accent/50' : ''
                  }`}
                >
                  <div className="flex items-center gap-2">
                    <RadioGroupItem value={option.id} id={`primary-${option.id}`} />
                    <span className="text-xs text-muted-foreground">Останется — {option.label}</span>
                  </div>
                  <div className="font-medium text-sm">{displayName(option.data)}</div>
                  <div className="text-xs text-muted-foreground">{contactSummary(option.data)}</div>
                </Label>
              ))}
            </RadioGroup>
          )}

          {mergedId && primaryId !== mergedId && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <ArrowRight className="h-4 w-4" />
              «{merged?.name}» будет скрыт из списков, его связи переносятся на «{primary?.name}».
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Отмена
          </Button>
          <Button
            disabled={!mergedId || primaryId === mergedId || merge.isPending}
            onClick={() => merge.mutate({ primaryId, mergedId: mergedId! })}
          >
            {merge.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Объединить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

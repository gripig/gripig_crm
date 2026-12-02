'use client'

// Раздел «Лиды» — Kanban-доска (ТЗ §8.2): колонки по статусам, drag-and-drop,
// серверные фильтры, массовые операции.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import { format } from 'date-fns'
import { ru } from 'date-fns/locale'
import {
  CalendarClock,
  Plus,
  Search,
  Settings2,
  UserRound,
} from 'lucide-react'
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from '@dnd-kit/core'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm } from '@/hooks/use-session'
import { useHashRoute } from '@/hooks/use-hash-route'
import { useSourceOptions, useUserOptions } from '@/components/contacts/reference-hooks'
import { LeadFormDialog } from '@/components/leads/lead-form-dialog'
import { BulkLeadsDialog } from '@/components/leads/bulk-leads-dialog'
import type { KanbanColumn, LeadRow } from '@/components/leads/lead-types'

export type { KanbanColumn }

interface BoardResponse {
  columns: KanbanColumn[]
}

export function LeadsView() {
  const hasPerm = useHasPerm()
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()

  const canCreate = hasPerm('leads', 'create')
  const canUpdate = hasPerm('leads', 'update')
  const canBulk = hasPerm('leads', 'bulk')
  const canManageStatuses = hasPerm('settings', 'manage')

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [responsibleId, setResponsibleId] = useState('all')
  const [sourceId, setSourceId] = useState('all')
  const [formOpen, setFormOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  const [dragging, setDragging] = useState<LeadRow | null>(null)

  const { data: users } = useUserOptions()
  const { data: sources } = useSourceOptions()

  const boardQuery = useQuery({
    queryKey: ['leads-kanban', search, responsibleId, sourceId],
    queryFn: () =>
      api<BoardResponse>('/leads/kanban', {
        query: {
          search: search || undefined,
          responsibleId: responsibleId !== 'all' ? responsibleId : undefined,
          sourceId: sourceId !== 'all' ? sourceId : undefined,
          perColumn: 50,
        },
      }),
  })

  const moveMutation = useMutation({
    mutationFn: ({ id, statusId }: { id: string; statusId: string }) =>
      api<LeadRow>(`/leads/${id}`, { method: 'PATCH', body: { statusId } }),
    onSuccess: (lead) => {
      toast.success(`Лид перемещён: ${lead.statusName}`)
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось переместить лид')
      queryClient.invalidateQueries({ queryKey: ['leads-kanban'] })
    },
  })

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

  function applySearch() {
    setSearch(searchInput.trim())
  }

  const columns = boardQuery.data?.columns ?? []

  function onDragStart(event: DragStartEvent) {
    const cardId = String(event.active.id)
    for (const column of columns) {
      const card = column.cards.find((c) => c.id === cardId)
      if (card) {
        setDragging(card)
        return
      }
    }
  }

  function onDragEnd(event: DragEndEvent) {
    setDragging(null)
    const cardId = String(event.active.id)
    const overId = event.over?.id ? String(event.over.id) : null
    if (!overId) return
    const card = dragging
    if (!card || card.statusId === overId) return
    const targetColumn = columns.find((c) => c.id === overId)
    if (!targetColumn) return
    if (targetColumn.kind === 'CONVERTED') {
      toast.error('Перевод в «Конвертирован» выполняется кнопкой «Создать сделку» в карточке лида')
      return
    }
    moveMutation.mutate({ id: cardId, statusId: overId })
  }

  const selectionInfo = useMemo(() => {
    const cards = columns.flatMap((c) => c.cards)
    return cards.filter((c) => selected.has(c.id))
  }, [columns, selected])

  function toggleSelect(id: string) {
    setSelected((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-52 max-w-sm">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-8"
            placeholder="Поиск: название, клиент, телефон, компания"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && applySearch()}
          />
        </div>
        {search && (
          <Button variant="ghost" onClick={() => { setSearchInput(''); setSearch('') }}>
            Сбросить
          </Button>
        )}
        <Select value={responsibleId} onValueChange={setResponsibleId}>
          <SelectTrigger className="w-44"><SelectValue placeholder="Ответственный" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все ответственные</SelectItem>
            {(users?.items ?? []).map((u) => (
              <SelectItem key={u.id} value={u.id}>{u.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={sourceId} onValueChange={setSourceId}>
          <SelectTrigger className="w-40"><SelectValue placeholder="Источник" /></SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Все источники</SelectItem>
            {(sources?.items ?? []).map((s) => (
              <SelectItem key={s.id} value={s.id}>{s.name}</SelectItem>
            ))}
          </SelectContent>
        </Select>
        {canManageStatuses && (
          <Button variant="outline" onClick={() => navigate('/settings/lead-statuses')}>
            <Settings2 className="h-4 w-4 mr-1" />
            Статусы
          </Button>
        )}
        {canBulk && (
          <Button
            variant="outline"
            disabled={selectionInfo.length === 0}
            onClick={() => setBulkOpen(true)}
          >
            Выбрано: {selectionInfo.length}
          </Button>
        )}
        {canCreate && (
          <Button className="ml-auto gap-2" onClick={() => setFormOpen(true)}>
            <Plus className="h-4 w-4" />
            Добавить лид
          </Button>
        )}
      </div>

      {boardQuery.isLoading ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-lg border p-3 space-y-3">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ))}
        </div>
      ) : (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
          <div className="flex gap-3 overflow-x-auto pb-3 -mx-1 px-1">
            {columns.map((column) => (
              <KanbanColumnView
                key={column.id}
                column={column}
                canUpdate={canUpdate}
                selected={selected}
                onToggle={toggleSelect}
                onOpen={(id) => navigate(`/leads/${id}`)}
              />
            ))}
            {columns.length === 0 && (
              <div className="rounded-lg border bg-muted/30 p-6 text-sm text-muted-foreground">
                Статусы лидов не настроены. Настройте их в разделе «Статусы лидов».
              </div>
            )}
          </div>
          <DragOverlay>
            {dragging && (
              <div className="w-64 rotate-2 opacity-95">
                <LeadCard card={dragging} draggable={false} />
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}

      {columns.every((c) => c.total === 0) && !search && responsibleId === 'all' && sourceId === 'all' && (
        <div className="rounded-lg border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
          Лидов пока нет. Добавьте первый лид вручную — или подключите приём заявок с сайта (этап интеграций).
        </div>
      )}

      <LeadFormDialog open={formOpen} onOpenChange={setFormOpen} />
      <BulkLeadsDialog
        open={bulkOpen}
        leads={selectionInfo}
        onOpenChange={setBulkOpen}
        onDone={() => setSelected(new Set())}
      />
    </div>
  )
}

function KanbanColumnView({
  column,
  canUpdate,
  selected,
  onToggle,
  onOpen,
}: {
  column: KanbanColumn
  canUpdate: boolean
  selected: Set<string>
  onToggle: (id: string) => void
  onOpen: (id: string) => void
}) {
  const { setNodeRef, isOver } = useDroppable({ id: column.id })
  return (
    <div
      ref={setNodeRef}
      className={`w-72 shrink-0 rounded-lg border bg-muted/40 flex flex-col ${
        isOver ? 'ring-2 ring-primary/50 bg-accent/40' : ''
      }`}
    >
      <div className="flex items-center gap-2 px-3 py-2.5 border-b bg-background/60 rounded-t-lg">
        <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: column.color }} />
        <span className="font-medium text-sm truncate">{column.name}</span>
        <Badge variant="secondary" className="ml-auto">{column.total}</Badge>
      </div>
      <div className="p-2 space-y-2 min-h-24 max-h-[calc(100vh-320px)] overflow-y-auto">
        {column.cards.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">Пусто</p>
        ) : (
          column.cards.map((card) => (
            <LeadCard
              key={card.id}
              card={card}
              draggable={canUpdate}
              selectable
              selected={selected.has(card.id)}
              onToggle={onToggle}
              onOpen={() => onOpen(card.id)}
            />
          ))
        )}
        {column.total > column.cards.length && (
          <p className="text-xs text-muted-foreground text-center py-1">
            Показаны первые {column.cards.length} из {column.total}
          </p>
        )}
      </div>
    </div>
  )
}

function LeadCard({
  card,
  draggable,
  selectable,
  selected,
  onToggle,
  onOpen,
}: {
  card: LeadRow
  draggable: boolean
  selectable?: boolean
  selected?: boolean
  onToggle?: (id: string) => void
  onOpen?: () => void
}) {
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id: card.id,
    disabled: !draggable,
  })

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={`rounded-md border bg-background p-2.5 text-sm space-y-1.5 cursor-grab active:cursor-grabbing ${
        isDragging ? 'opacity-40' : ''
      } ${selected ? 'ring-2 ring-primary' : ''}`}
    >
      <div className="flex items-start gap-2">
        {selectable && onToggle && (
          <input
            type="checkbox"
            className="mt-0.5 cursor-pointer"
            checked={selected}
            onChange={() => onToggle(card.id)}
            onClick={(e) => e.stopPropagation()}
            aria-label={`Выбрать лид ${card.title}`}
          />
        )}
        <button
          className="font-medium text-left hover:underline line-clamp-2"
          onClick={(e) => {
            e.stopPropagation()
            onOpen?.()
          }}
        >
          {card.title}
        </button>
      </div>
      {card.clientName && <div className="text-xs text-muted-foreground">{card.clientName}</div>}
      {card.phone && <div className="text-xs">{card.phone}</div>}
      {card.companyName && <div className="text-xs text-muted-foreground truncate">{card.companyName}</div>}
      {card.nextActivity && (
        <div className="text-xs text-amber-600 flex items-center gap-1">
          <CalendarClock className="h-3 w-3 shrink-0" />
          <span className="truncate">{format(new Date(card.nextActivity.startAt), 'd MMM HH:mm', { locale: ru })} · {card.nextActivity.title}</span>
        </div>
      )}
      <div className="flex items-center justify-between text-xs text-muted-foreground pt-0.5">
        <span className="flex items-center gap-1 truncate max-w-32">
          <UserRound className="h-3 w-3 shrink-0" />
          {card.responsibleName}
        </span>
        <span>{format(new Date(card.createdAt), 'd MMM', { locale: ru })}</span>
      </div>
    </div>
  )
}

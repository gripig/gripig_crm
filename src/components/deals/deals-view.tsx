'use client'

// Раздел «Сделки» — Kanban-доска (ТЗ §9): воронки, этапы, drag-and-drop, массовые операции.

import { useMemo, useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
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
import { useUserOptions } from '@/components/contacts/reference-hooks'
import { DealFormDialog } from '@/components/deals/deal-form-dialog'
import { BulkDealsDialog } from '@/components/deals/bulk-deals-dialog'
import type { DealKanbanColumn, DealRow, PipelineRow } from '@/components/deals/deal-types'

export type { DealKanbanColumn }

interface BoardResponse {
  pipeline: { id: string; name: string; isDefault: boolean }
  columns: DealKanbanColumn[]
}

function formatMoney(value: string | null, currency: string): string {
  if (!value) return ''
  const num = Number(value)
  if (!Number.isFinite(num)) return ''
  return `${num.toLocaleString('ru-RU', { maximumFractionDigits: 2 })} ${currency === 'RUB' ? '₽' : currency}`
}

export function DealsView() {
  const hasPerm = useHasPerm()
  const { navigate } = useHashRoute()
  const queryClient = useQueryClient()

  const canCreate = hasPerm('deals', 'create')
  const canUpdate = hasPerm('deals', 'update')
  const canBulk = hasPerm('deals', 'bulk')
  const canManage = hasPerm('settings', 'manage')

  const [searchInput, setSearchInput] = useState('')
  const [search, setSearch] = useState('')
  const [responsibleId, setResponsibleId] = useState('all')
  const [formOpen, setFormOpen] = useState(false)
  const [selected, setSelected] = useState<Set<string>>(new Set())
  const [bulkOpen, setBulkOpen] = useState(false)
  const [dragging, setDragging] = useState<DealRow | null>(null)

  const { data: users } = useUserOptions()

  const pipelinesQuery = useQuery({
    queryKey: ['pipelines-options'],
    queryFn: () => api<{ items: PipelineRow[] }>('/pipelines'),
    staleTime: 30_000,
  })

  const pipelines = pipelinesQuery.data?.items ?? []
  const defaultPipeline = pipelines.find((p) => p.isDefault) ?? pipelines[0]
  const [explicitPipelineId, setExplicitPipelineId] = useState<string>('')
  const activePipelineId = pipelines.find((p) => p.id === explicitPipelineId)?.id ?? defaultPipeline?.id ?? ''

  const boardQuery = useQuery({
    queryKey: ['deals-kanban', activePipelineId, search, responsibleId],
    queryFn: () =>
      api<BoardResponse>('/deals/kanban', {
        query: {
          pipelineId: activePipelineId || undefined,
          search: search || undefined,
          responsibleId: responsibleId !== 'all' ? responsibleId : undefined,
          perColumn: 50,
        },
      }),
    enabled: !!activePipelineId,
  })

  const moveMutation = useMutation({
    mutationFn: ({ id, stageId }: { id: string; stageId: string }) =>
      api<DealRow>(`/deals/${id}/move`, { method: 'POST', body: { stageId } }),
    onSuccess: (deal) => {
      toast.success(`Сделка перемещена: ${deal.stageName}`)
      queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
      queryClient.invalidateQueries({ queryKey: ['history'] })
    },
    onError: (error) => {
      toast.error(error instanceof ApiClientError ? error.message : 'Не удалось переместить сделку')
      queryClient.invalidateQueries({ queryKey: ['deals-kanban'] })
    },
  })

  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 6 } }))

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
    if (!card || card.stageId === overId) return
    const targetColumn = columns.find((c) => c.id === overId)
    if (!targetColumn) return
    if (targetColumn.kind !== 'OPEN') {
      toast.error(`Этап «${targetColumn.name}» закрытый — используйте «Закрыть сделку» в карточке`)
      return
    }
    if (card.closedAt) {
      toast.error('Сделка уже закрыта — перемещение недоступно')
      return
    }
    moveMutation.mutate({ id: cardId, stageId: overId })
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
            placeholder="Поиск: название, клиент, компания"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && setSearch(searchInput.trim())}
          />
        </div>
        {search && (
          <Button variant="ghost" onClick={() => { setSearchInput(''); setSearch('') }}>
            Сбросить
          </Button>
        )}
        {pipelines.length > 1 && (
          <Select value={activePipelineId} onValueChange={setExplicitPipelineId}>
            <SelectTrigger className="w-48"><SelectValue placeholder="Воронка" /></SelectTrigger>
            <SelectContent>
              {pipelines.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}{p.isDefault ? ' (основная)' : ''}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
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
        {canManage && (
          <Button variant="outline" onClick={() => navigate('/settings/pipelines')}>
            <Settings2 className="h-4 w-4 mr-1" />
            Воронки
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
            Добавить сделку
          </Button>
        )}
      </div>

      {pipelinesQuery.isLoading || !activePipelineId ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="rounded-lg border p-3 space-y-3">
              <Skeleton className="h-5 w-24" />
              <Skeleton className="h-16 w-full" />
            </div>
          ))}
        </div>
      ) : !boardQuery.isLoading && pipelines.length === 0 ? (
        <div className="rounded-lg border bg-muted/30 p-6 text-center text-sm text-muted-foreground">
          Не настроена ни одна воронка продаж. Настройте воронку в разделе «Воронки».
        </div>
      ) : (
        <DndContext sensors={sensors} onDragStart={onDragStart} onDragEnd={onDragEnd}>
          <div className="flex gap-3 overflow-x-auto pb-3 -mx-1 px-1">
            {columns.map((column) => (
              <DealsKanbanColumnView
                key={column.id}
                column={column}
                canUpdate={canUpdate}
                selected={selected}
                onToggle={toggleSelect}
                onOpen={(id) => navigate(`/deals/${id}`)}
              />
            ))}
          </div>
          <DragOverlay>
            {dragging && (
              <div className="w-64 rotate-2 opacity-95">
                <DealCard card={dragging} draggable={false} />
              </div>
            )}
          </DragOverlay>
        </DndContext>
      )}

      <DealFormDialog open={formOpen} onOpenChange={setFormOpen} />
      <BulkDealsDialog
        open={bulkOpen}
        deals={selectionInfo}
        onOpenChange={setBulkOpen}
        onDone={() => setSelected(new Set())}
      />
    </div>
  )
}

function DealsKanbanColumnView({
  column,
  canUpdate,
  selected,
  onToggle,
  onOpen,
}: {
  column: DealKanbanColumn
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
        {column.amountSum && Number(column.amountSum) > 0 && (
          <span className="text-xs text-muted-foreground">{formatMoney(column.amountSum, 'RUB')}</span>
        )}
      </div>
      <div className="p-2 space-y-2 min-h-24 max-h-[calc(100vh-320px)] overflow-y-auto">
        {column.cards.length === 0 ? (
          <p className="text-xs text-muted-foreground text-center py-4">Пусто</p>
        ) : (
          column.cards.map((card) => (
            <DealCard
              key={card.id}
              card={card}
              draggable={canUpdate && !card.closedAt}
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

function DealCard({
  card,
  draggable,
  selectable,
  selected,
  onToggle,
  onOpen,
}: {
  card: DealRow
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
            aria-label={`Выбрать сделку ${card.title}`}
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
      {card.amount && <div className="text-sm font-medium">{formatMoney(card.amount, card.currency)}</div>}
      {card.contactName && <div className="text-xs text-muted-foreground">{card.contactName}</div>}
      {card.companyName && <div className="text-xs text-muted-foreground truncate">{card.companyName}</div>}
      {card.closeResult && (
        <Badge variant="outline" className={card.closeResult === 'WON' ? 'text-emerald-700 border-emerald-300' : 'text-red-700 border-red-300'}>
          {card.closeResult === 'WON' ? 'Успешно' : 'Проиграна'}
        </Badge>
      )}
      <div className="flex items-center justify-between text-xs text-muted-foreground pt-0.5">
        <span className="flex items-center gap-1 truncate max-w-32">
          <UserRound className="h-3 w-3 shrink-0" />
          {card.responsibleName}
        </span>
        {card.expectedCloseDate && <span>до {new Date(card.expectedCloseDate).toLocaleDateString('ru-RU')}</span>}
      </div>
    </div>
  )
}

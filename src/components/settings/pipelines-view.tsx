'use client'

// Настройки воронок продаж, этапов и причин отказа (ТЗ §9, право settings:manage).

import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { toast } from 'sonner'
import {
  ArrowDown,
  ArrowUp,
  Home,
  Loader2,
  Pencil,
  Plus,
  Star,
  Trash2,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Skeleton } from '@/components/ui/skeleton'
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { api, ApiClientError } from '@/lib/api-client'
import { useHasPerm } from '@/hooks/use-session'
import type { LossReasonRow, PipelineRow } from '@/components/deals/deal-types'

const KIND_LABELS: Record<string, string> = {
  OPEN: 'Открытый',
  WON: 'Успешно',
  LOST: 'Проиграна',
}

export function PipelinesView() {
  const hasPerm = useHasPerm()
  const canManage = hasPerm('settings', 'manage')
  const queryClient = useQueryClient()

  const [pipelineForm, setPipelineForm] = useState<{ open: boolean; pipeline: PipelineRow | null }>({ open: false, pipeline: null })
  const [deletePipelineTarget, setDeletePipelineTarget] = useState<PipelineRow | null>(null)
  const [stageForm, setStageForm] = useState<{ open: boolean; pipelineId: string; pipelineName: string; stage: PipelineRow['stages'][number] | null }>({ open: false, pipelineId: '', pipelineName: '', stage: null })
  const [stageDelete, setStageDelete] = useState<{ pipelineId: string; stage: PipelineRow['stages'][number]; stages: PipelineRow['stages'] } | null>(null)
  const [reasonForm, setReasonForm] = useState<{ open: boolean; reason: LossReasonRow | null }>({ open: false, reason: null })
  const [deleteReasonTarget, setDeleteReasonTarget] = useState<LossReasonRow | null>(null)

  const pipelinesQuery = useQuery({
    queryKey: ['pipelines-manage'],
    queryFn: () => api<{ items: PipelineRow[] }>('/pipelines/settings'),
  })
  const reasonsQuery = useQuery({
    queryKey: ['loss-reasons-manage'],
    queryFn: () => api<{ items: LossReasonRow[] }>('/loss-reasons'),
  })

  const reorderPipelines = useMutation({
    mutationFn: (ids: string[]) => api('/pipelines/reorder', { method: 'POST', body: { ids } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['pipelines-manage'] }),
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось изменить порядок'),
  })

  const reorderStages = useMutation({
    mutationFn: ({ pipelineId, ids }: { pipelineId: string; ids: string[] }) =>
      api(`/pipelines/${pipelineId}/stages/reorder`, { method: 'POST', body: { ids } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['pipelines-manage'] })
      queryClient.invalidateQueries({ queryKey: ['pipelines-options'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось изменить порядок'),
  })

  const makeDefault = useMutation({
    mutationFn: (id: string) => api(`/pipelines/${id}`, { method: 'POST' }),
    onSuccess: () => {
      toast.success('Воронка назначена основной')
      queryClient.invalidateQueries({ queryKey: ['pipelines-manage'] })
      queryClient.invalidateQueries({ queryKey: ['pipelines-options'] })
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось назначить основную воронку'),
  })

  const deletePipeline = useMutation({
    mutationFn: (id: string) => api(`/pipelines/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Воронка удалена')
      queryClient.invalidateQueries({ queryKey: ['pipelines-manage'] })
      queryClient.invalidateQueries({ queryKey: ['pipelines-options'] })
      setDeletePipelineTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить воронку'),
  })

  const deleteStage = useMutation({
    mutationFn: ({ pipelineId, stageId, targetStageId }: { pipelineId: string; stageId: string; targetStageId?: string }) => {
      const query = targetStageId ? `?targetStageId=${targetStageId}` : ''
      return api(`/pipelines/${pipelineId}/stages/${stageId}${query}`, { method: 'DELETE' })
    },
    onSuccess: () => {
      toast.success('Этап удалён')
      queryClient.invalidateQueries({ queryKey: ['pipelines-manage'] })
      queryClient.invalidateQueries({ queryKey: ['pipelines-options'] })
      setStageDelete(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить этап'),
  })

  const deleteReason = useMutation({
    mutationFn: (id: string) => api(`/loss-reasons/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Причина удалена')
      queryClient.invalidateQueries({ queryKey: ['loss-reasons-manage'] })
      queryClient.invalidateQueries({ queryKey: ['loss-reasons'] })
      setDeleteReasonTarget(null)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось удалить причину'),
  })

  const pipelines = pipelinesQuery.data?.items ?? []
  const reasons = reasonsQuery.data?.items ?? []

  function movePipeline(index: number, direction: -1 | 1) {
    const next = [...pipelines]
    const target = index + direction
    if (target < 0 || target >= next.length) return
    ;[next[index], next[target]] = [next[target], next[index]]
    reorderPipelines.mutate(next.map((p) => p.id))
  }

  function moveStage(pipeline: PipelineRow, index: number, direction: -1 | 1) {
    const ids = pipeline.stages.map((s) => s.id)
    const target = index + direction
    if (target < 0 || target >= ids.length) return
    ;[ids[index], ids[target]] = [ids[target], ids[index]]
    reorderStages.mutate({ pipelineId: pipeline.id, ids })
  }

  if (!canManage) {
    return (
      <div className="rounded-lg border bg-muted/30 p-8 text-center">
        <p className="text-lg font-medium">Недостаточно прав</p>
        <p className="mt-1 text-sm text-muted-foreground">Воронки и причины отказа настраивает суперадминистратор.</p>
      </div>
    )
  }

  return (
    <div className="space-y-6 max-w-3xl">
      <section className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            Воронки — наборы этапов движения сделки. Основная воронка используется по умолчанию при конвертации
            лидов и создании сделок. Закрывающие этапы «Успешно»/«Проиграна» нужны для фиксации результата.
          </p>
          <Button
            className="gap-2 shrink-0"
            onClick={() => setPipelineForm({ open: true, pipeline: null })}
          >
            <Plus className="h-4 w-4" />
            Воронка
          </Button>
        </div>

        {pipelinesQuery.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-16 w-full" />
            <Skeleton className="h-16 w-full" />
          </div>
        ) : (
          <div className="space-y-3">
            {pipelines.map((pipeline, index) => (
              <div key={pipeline.id} className="rounded-lg border">
                <div className="flex items-center gap-3 p-3 border-b">
                  <span className="font-medium text-sm">{pipeline.name}</span>
                  {pipeline.isDefault && (
                    <Badge variant="outline" className="gap-1"><Home className="h-3 w-3" />Основная</Badge>
                  )}
                  <span className="text-xs text-muted-foreground">сделок: {pipeline.dealsCount}</span>
                  <div className="ml-auto flex items-center gap-1">
                    {!pipeline.isDefault && (
                      <Button variant="ghost" size="icon" aria-label="Сделать основной" onClick={() => makeDefault.mutate(pipeline.id)}>
                        <Star className="h-4 w-4" />
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Редактировать воронку"
                      onClick={() => setPipelineForm({ open: true, pipeline })}
                    >
                      <Pencil className="h-4 w-4" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label="Удалить воронку"
                      className="text-destructive"
                      disabled={pipeline.dealsCount > 0 || pipelines.length <= 1}
                      onClick={() => setDeletePipelineTarget(pipeline)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" disabled={index === 0 || reorderPipelines.isPending} aria-label="Выше" onClick={() => movePipeline(index, -1)}>
                      <ArrowUp className="h-4 w-4" />
                    </Button>
                    <Button variant="ghost" size="icon" disabled={index === pipelines.length - 1 || reorderPipelines.isPending} aria-label="Ниже" onClick={() => movePipeline(index, 1)}>
                      <ArrowDown className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
                <div className="divide-y">
                  {pipeline.stages.map((stage, stageIndex) => (
                    <div key={stage.id} className="flex items-center gap-3 px-3 py-2">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ backgroundColor: stage.color }} />
                      <span className="text-sm">{stage.name}</span>
                      <Badge variant="secondary" className="text-xs">{KIND_LABELS[stage.kind]}</Badge>
                      <span className="text-xs text-muted-foreground ml-auto">сделок: {stage.dealsCount}</span>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Редактировать этап"
                        onClick={() => setStageForm({ open: true, pipelineId: pipeline.id, pipelineName: pipeline.name, stage })}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        aria-label="Удалить этап"
                        className="text-destructive"
                        onClick={() => setStageDelete({ pipelineId: pipeline.id, stage, stages: pipeline.stages })}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" disabled={stageIndex === 0 || reorderStages.isPending} aria-label="Этап выше" onClick={() => moveStage(pipeline, stageIndex, -1)}>
                        <ArrowUp className="h-3.5 w-3.5" />
                      </Button>
                      <Button variant="ghost" size="icon" disabled={stageIndex === pipeline.stages.length - 1 || reorderStages.isPending} aria-label="Этап ниже" onClick={() => moveStage(pipeline, stageIndex, 1)}>
                        <ArrowDown className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  ))}
                  {pipeline.stages.length === 0 && (
                    <div className="px-3 py-2 text-xs text-muted-foreground">В воронке нет этапов — добавьте первый</div>
                  )}
                </div>
                <div className="p-3 pt-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-1"
                    onClick={() => setStageForm({ open: true, pipelineId: pipeline.id, pipelineName: pipeline.name, stage: null })}
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Этап
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-start justify-between gap-4">
          <p className="text-sm text-muted-foreground">
            Причины отказа выбираются при закрытии сделки как проигранной. Удалить можно только неиспользуемую причину.
          </p>
          <Button
            variant="outline"
            className="gap-2 shrink-0"
            onClick={() => setReasonForm({ open: true, reason: null })}
          >
            <Plus className="h-4 w-4" />
            Причина
          </Button>
        </div>
        <div className="rounded-lg border divide-y">
          {reasonsQuery.isLoading ? (
            <div className="p-3"><Skeleton className="h-5 w-full" /></div>
          ) : reasons.length === 0 ? (
            <div className="p-3 text-sm text-muted-foreground">Причины не настроены</div>
          ) : (
            reasons.map((reason) => (
              <div key={reason.id} className="flex items-center gap-3 p-3">
                <span className="text-sm font-medium">{reason.name}</span>
                <span className="text-xs text-muted-foreground ml-auto">сделок: {reason.dealsCount}</span>
                <Button variant="ghost" size="icon" aria-label="Редактировать причину" onClick={() => setReasonForm({ open: true, reason })}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="Удалить причину"
                  className="text-destructive"
                  disabled={reason.dealsCount > 0}
                  onClick={() => setDeleteReasonTarget(reason)}
                >
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            ))
          )}
        </div>
      </section>

      <PipelineFormDialog open={pipelineForm.open} pipeline={pipelineForm.pipeline} onOpenChange={(open) => setPipelineForm({ open, pipeline: open ? pipelineForm.pipeline : null })} />
      <StageFormDialog
        open={stageForm.open}
        pipelineId={stageForm.pipelineId}
        pipelineName={stageForm.pipelineName}
        stage={stageForm.stage}
        onOpenChange={(open) => setStageForm({ ...stageForm, open, stage: open ? stageForm.stage : null })}
      />
      <ReasonFormDialog open={reasonForm.open} reason={reasonForm.reason} onOpenChange={(open) => setReasonForm({ open, reason: open ? reasonForm.reason : null })} />

      <AlertDialog open={!!deletePipelineTarget} onOpenChange={(open) => !open && setDeletePipelineTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить воронку?</AlertDialogTitle>
            <AlertDialogDescription>
              Воронка «{deletePipelineTarget?.name}» и все её этапы будут удалены. Удаление возможно только для
              воронки без сделок.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deletePipelineTarget && deletePipeline.mutate(deletePipelineTarget.id)}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <StageDeleteDialog
        target={stageDelete}
        onOpenChange={(open) => !open && setStageDelete(null)}
        onConfirm={(pipelineId, stageId, targetStageId) => deleteStage.mutate({ pipelineId, stageId, targetStageId })}
        isPending={deleteStage.isPending}
      />

      <AlertDialog open={!!deleteReasonTarget} onOpenChange={(open) => !open && setDeleteReasonTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Удалить причину отказа?</AlertDialogTitle>
            <AlertDialogDescription>
              Причина «{deleteReasonTarget?.name}» будет удалена из справочника. Удаление возможно только для
              неиспользуемой причины.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Отмена</AlertDialogCancel>
            <AlertDialogAction
              className="bg-destructive text-white hover:bg-destructive/90"
              onClick={() => deleteReasonTarget && deleteReason.mutate(deleteReasonTarget.id)}
            >
              Удалить
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}

function PipelineFormDialog({
  open,
  pipeline,
  onOpenChange,
}: {
  open: boolean
  pipeline: PipelineRow | null
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [isDefault, setIsDefault] = useState(false)
  const [initialized, setInitialized] = useState<string | null>(null)
  const key = pipeline?.id ?? 'new'

  if (open && initialized !== key) {
    setInitialized(key)
    setName(pipeline?.name ?? '')
    setIsDefault(pipeline?.isDefault ?? false)
  }

  const save = useMutation({
    mutationFn: () => {
      if (pipeline) {
        return api(`/pipelines/${pipeline.id}`, { method: 'PATCH', body: { name, isDefault } })
      }
      return api('/pipelines/settings', { method: 'POST', body: { name, isDefault } })
    },
    onSuccess: () => {
      toast.success(pipeline ? 'Воронка сохранена' : 'Воронка создана')
      queryClient.invalidateQueries({ queryKey: ['pipelines-manage'] })
      queryClient.invalidateQueries({ queryKey: ['pipelines-options'] })
      setInitialized(null)
      onOpenChange(false)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось сохранить воронку'),
  })

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setInitialized(null); onOpenChange(next) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{pipeline ? 'Редактирование воронки' : 'Новая воронка'}</DialogTitle>
          <DialogDescription>
            После создания добавьте в воронку этапы, включая закрывающие «Успешно» и «Проиграна».
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="pipeline-name">Название *</Label>
            <Input id="pipeline-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Розница" />
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} className="cursor-pointer" />
            Основная воронка (по умолчанию для новых сделок и конвертации)
          </label>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setInitialized(null); onOpenChange(false) }}>Отмена</Button>
          <Button disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function StageFormDialog({
  open,
  pipelineId,
  pipelineName,
  stage,
  onOpenChange,
}: {
  open: boolean
  pipelineId: string
  pipelineName: string
  stage: PipelineRow['stages'][number] | null
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [color, setColor] = useState('#94a3b8')
  const [kind, setKind] = useState<'OPEN' | 'WON' | 'LOST'>('OPEN')
  const [initialized, setInitialized] = useState<string | null>(null)
  const key = stage?.id ?? `new-${pipelineId}`

  if (open && initialized !== key) {
    setInitialized(key)
    setName(stage?.name ?? '')
    setColor(stage?.color ?? '#94a3b8')
    setKind(stage?.kind ?? 'OPEN')
  }

  const save = useMutation({
    mutationFn: () => {
      const body = { name, color, kind }
      if (stage) {
        return api(`/pipelines/${pipelineId}/stages/${stage.id}`, { method: 'PATCH', body })
      }
      return api(`/pipelines/${pipelineId}/stages`, { method: 'POST', body })
    },
    onSuccess: () => {
      toast.success(stage ? 'Этап сохранён' : 'Этап создан')
      queryClient.invalidateQueries({ queryKey: ['pipelines-manage'] })
      queryClient.invalidateQueries({ queryKey: ['pipelines-options'] })
      setInitialized(null)
      onOpenChange(false)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось сохранить этап'),
  })

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setInitialized(null); onOpenChange(next) }}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{stage ? 'Редактирование этапа' : 'Новый этап'}</DialogTitle>
          <DialogDescription>Воронка: {pipelineName}</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="stage-name">Название *</Label>
            <Input id="stage-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Квалификация" />
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <Label htmlFor="stage-color">Цвет</Label>
              <div className="flex items-center gap-2">
                <input
                  id="stage-color"
                  type="color"
                  className="h-9 w-12 rounded border cursor-pointer bg-transparent"
                  value={color}
                  onChange={(e) => setColor(e.target.value)}
                />
                <span className="text-sm text-muted-foreground">{color}</span>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Тип</Label>
              <Select value={kind} onValueChange={(v) => setKind(v as typeof kind)}>
                <SelectTrigger className="w-full"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="OPEN">Открытый</SelectItem>
                  <SelectItem value="WON">Успешно (закрывающий)</SelectItem>
                  <SelectItem value="LOST">Проиграна (закрывающий)</SelectItem>
                </SelectContent>
              </Select>
              {stage && stage.dealsCount > 0 && (
                <p className="text-xs text-muted-foreground">Тип этапа со сделками менять нельзя.</p>
              )}
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setInitialized(null); onOpenChange(false) }}>Отмена</Button>
          <Button disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function ReasonFormDialog({
  open,
  reason,
  onOpenChange,
}: {
  open: boolean
  reason: LossReasonRow | null
  onOpenChange: (open: boolean) => void
}) {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [initialized, setInitialized] = useState<string | null>(null)
  const key = reason?.id ?? 'new'

  if (open && initialized !== key) {
    setInitialized(key)
    setName(reason?.name ?? '')
  }

  const save = useMutation({
    mutationFn: () => {
      if (reason) {
        return api(`/loss-reasons/${reason.id}`, { method: 'PATCH', body: { name } })
      }
      return api('/loss-reasons', { method: 'POST', body: { name } })
    },
    onSuccess: () => {
      toast.success(reason ? 'Причина сохранена' : 'Причина создана')
      queryClient.invalidateQueries({ queryKey: ['loss-reasons-manage'] })
      queryClient.invalidateQueries({ queryKey: ['loss-reasons'] })
      setInitialized(null)
      onOpenChange(false)
    },
    onError: (error) => toast.error(error instanceof ApiClientError ? error.message : 'Не удалось сохранить причину'),
  })

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) setInitialized(null); onOpenChange(next) }}>
      <DialogContent className="max-w-sm">
        <DialogHeader>
          <DialogTitle>{reason ? 'Редактирование причины' : 'Новая причина отказа'}</DialogTitle>
        </DialogHeader>
        <div className="space-y-1.5">
          <Label htmlFor="reason-name">Название *</Label>
          <Input id="reason-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="Дорого" />
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => { setInitialized(null); onOpenChange(false) }}>Отмена</Button>
          <Button disabled={!name.trim() || save.isPending} onClick={() => save.mutate()}>
            {save.isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Сохранить
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}

function StageDeleteDialog({
  target,
  onOpenChange,
  onConfirm,
  isPending,
}: {
  target: { pipelineId: string; stage: PipelineRow['stages'][number]; stages: PipelineRow['stages'] } | null
  onOpenChange: (open: boolean) => void
  onConfirm: (pipelineId: string, stageId: string, targetStageId?: string) => void
  isPending: boolean
}) {
  const [moveTo, setMoveTo] = useState<string>('')
  const needsTarget = !!target && target.stage.dealsCount > 0
  const otherStages = (target?.stages ?? []).filter((s) => s.id !== target?.stage.id)

  return (
    <AlertDialog open={!!target} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Удалить этап «{target?.stage.name}»?</AlertDialogTitle>
          <AlertDialogDescription>
            {needsTarget
              ? `В этапе ${target?.stage.dealsCount} сделок. Выберите этап воронки, в который они будут перенесены.`
              : 'Этап пуст и будет удалён без последствий.'}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {needsTarget && (
          <Select value={moveTo || undefined} onValueChange={setMoveTo}>
            <SelectTrigger className="w-full"><SelectValue placeholder="Куда перенести сделки" /></SelectTrigger>
            <SelectContent>
              {otherStages.map((s) => (
                <SelectItem key={s.id} value={s.id}>{s.name} ({KIND_LABELS[s.kind]})</SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
        <AlertDialogFooter>
          <AlertDialogCancel>Отмена</AlertDialogCancel>
          <AlertDialogAction
            disabled={isPending || (needsTarget && !moveTo)}
            onClick={() => target && onConfirm(target.pipelineId, target.stage.id, needsTarget ? moveTo : undefined)}
          >
            {isPending && <Loader2 className="h-4 w-4 mr-2 animate-spin" />}
            Удалить
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

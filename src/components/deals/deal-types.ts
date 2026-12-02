// Общие типы раздела «Сделки».

export interface DealRow {
  id: string
  title: string
  amount: string | null
  currency: string
  contactId: string | null
  contactName: string | null
  companyId: string | null
  companyName: string | null
  pipelineId: string
  pipelineName: string
  stageId: string
  stageName: string
  stageColor: string
  stageKind: string
  sourceId: string | null
  sourceName: string | null
  expectedCloseDate: string | null
  closedAt: string | null
  closeResult: string | null
  lossReasonId: string | null
  lossReasonName: string | null
  comment: string | null
  leadId: string | null
  responsibleId: string
  responsibleName: string
  deletedAt: string | null
  createdAt: string
  updatedAt: string
}

export interface DealKanbanColumn {
  id: string
  name: string
  color: string
  kind: string
  sortOrder: number
  total: number
  amountSum: string | null
  cards: DealRow[]
}

export interface PipelineRow {
  id: string
  name: string
  isDefault: boolean
  sortOrder: number
  dealsCount: number
  stages: {
    id: string
    name: string
    color: string
    kind: 'OPEN' | 'WON' | 'LOST'
    sortOrder: number
    dealsCount: number
  }[]
}

export interface LossReasonRow {
  id: string
  name: string
  dealsCount: number
}

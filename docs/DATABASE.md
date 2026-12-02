# Схема базы данных (PostgreSQL 16) — справочник таблиц

Сгенерировано из `prisma/schema.prisma` (источник истины). Все бизнес-таблицы содержат `organizationId` — мультитенантная изоляция (ТЗ §17). Даты — `timestamp(3)` UTC.

## Таблицы (33)

### Organization

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| name | String | — |
| timezone | String | default: "Asia/Yekaterinburg" |
| locale | String | default: "ru" |
| currencyDefault | String | default: "RUB" |
| leadDistributionMode | DistributionMode | default: ROUND_ROBIN |
| defaultResponsibleId | String? | — |
| roundRobinCounter | Int | default: 0 |
| authVersion | Int | default: 1 |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| defaultResponsible | User? | FK |
| users[] | User[] | FK |
| sessions[] | Session[] | — |
| departments[] | Department[] | — |
| roles[] | Role[] | — |
| leadSources[] | LeadSource[] | — |
| companies[] | Company[] | — |
| contacts[] | Contact[] | — |
| contactMerges[] | ContactMerge[] | — |
| leadStatuses[] | LeadStatus[] | — |
| leads[] | Lead[] | — |
| salesPipelines[] | SalesPipeline[] | — |
| lossReasons[] | LossReason[] | — |
| deals[] | Deal[] | — |
| activityTypes[] | ActivityType[] | — |
| activities[] | Activity[] | — |
| comments[] | Comment[] | — |
| attachments[] | Attachment[] | — |
| notifications[] | Notification[] | — |
| auditLogs[] | AuditLog[] | — |
| apiKeys[] | ApiKey[] | — |
| integrationLogs[] | IntegrationLog[] | — |
| integrationIdempotency[] | IntegrationIdempotency[] | — |
| contactImports[] | ContactImport[] | — |
| customFields[] | CustomField[] | — |
| customFieldOptions[] | CustomFieldOption[] | — |
| customFieldValues[] | CustomFieldValue[] | — |
| salesPipelineStages[] | SalesPipelineStage[] | — |
| distributionRules[] | LeadDistributionRule[] | — |

### LeadDistributionRule

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| sourceId | String | — |
| mode | DistributionMode | — |
| fixedUserId | String? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| source | LeadSource | FK |
| fixedUser | User? | FK |

### Department

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| parentId | String? | — |
| headUserId | String? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| parent | Department? | FK |
| children[] | Department[] | FK |
| head | User? | FK |
| users[] | User[] | FK |

### User

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| email | String | уникальное |
| passwordHash | String | — |
| firstName | String | — |
| lastName | String? | — |
| middleName | String? | — |
| phone | String? | — |
| isSuperAdmin | Boolean | default: false |
| isActive | Boolean | default: true |
| mustChangePassword | Boolean | default: false |
| departmentId | String? | — |
| lastLoginAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| department | Department? | FK |
| headedDepartments[] | Department[] | FK |
| orgDefaultFor[] | Organization[] | FK |
| distributionRulesFor[] | LeadDistributionRule[] | FK |
| sessions[] | Session[] | — |
| roles[] | UserRole[] | — |
| permissions[] | UserPermission[] | — |
| companies[] | Company[] | FK |
| contacts[] | Contact[] | FK |
| contactMerges[] | ContactMerge[] | FK |
| leads[] | Lead[] | FK |
| deals[] | Deal[] | FK |
| activities[] | Activity[] | FK |
| comments[] | Comment[] | FK |
| attachments[] | Attachment[] | FK |
| notifications[] | Notification[] | FK |
| auditLogs[] | AuditLog[] | FK |
| apiKeys[] | ApiKey[] | FK |
| imports[] | ContactImport[] | FK |

### Session

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| userId | String | — |
| tokenHash | String | уникальное |
| expiresAt | DateTime | — |
| absoluteExpiresAt | DateTime | — |
| ip | String? | — |
| userAgent | String? | — |
| revokedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| user | User | FK |

### LoginAttempt

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| email | String | — |
| ip | String? | — |
| success | Boolean | — |
| createdAt | DateTime | default: now( |

### Role

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| description | String? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| permissions[] | RolePermission[] | — |
| users[] | UserRole[] | — |

### RolePermission

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| roleId | String | — |
| module | String | — |
| action | String | — |
| allowed | Boolean | default: false |
| scope | Scope? | — |
| role | Role | FK |

### UserRole

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| userId | String | — |
| roleId | String | — |
| user | User | FK |
| role | Role | FK |

### UserPermission

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| userId | String | — |
| module | String | — |
| action | String | — |
| state | UserPermissionState | — |
| scope | Scope? | — |
| user | User | FK |

### LeadSource

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| isSystem | Boolean | default: false |
| organization | Organization | FK |
| contacts[] | Contact[] | — |
| leads[] | Lead[] | — |
| deals[] | Deal[] | — |
| distributionRules[] | LeadDistributionRule[] | — |

### Company

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| inn | String? | — |
| phone | String? | — |
| email | String? | — |
| website | String? | — |
| legalAddress | String? | — |
| physicalAddress | String? | — |
| comment | String? | — |
| responsibleId | String | — |
| deletedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| responsible | User | FK |
| contacts[] | Contact[] | — |
| leads[] | Lead[] | — |
| deals[] | Deal[] | — |
| activities[] | Activity[] | — |

### Contact

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| firstName | String | — |
| lastName | String? | — |
| middleName | String? | — |
| phone | String? | — |
| phoneNormalized | String? | — |
| email | String? | — |
| emailNormalized | String? | — |
| companyId | String? | — |
| position | String? | — |
| comment | String? | — |
| sourceId | String? | — |
| responsibleId | String | — |
| mergedIntoId | String? | — |
| deletedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| company | Company? | FK |
| source | LeadSource? | FK |
| responsible | User | FK |
| mergedInto | Contact? | FK |
| mergedContacts[] | Contact[] | FK |
| mergesAsPrimary[] | ContactMerge[] | FK |
| mergesAsMerged[] | ContactMerge[] | FK |
| activities[] | Activity[] | — |
| deals[] | Deal[] | — |
| leads[] | Lead[] | — |

### ContactMerge

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| primaryId | String | — |
| mergedId | String | — |
| createdBy | String | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| primary | Contact | FK |
| merged | Contact | FK |
| creator | User | FK |

### LeadStatus

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| color | String | default: "#94a3b8" |
| sortOrder | Int | default: 0 |
| kind | LeadStatusKind | default: OPEN |
| isInitial | Boolean | default: false |
| organization | Organization | FK |
| leads[] | Lead[] | — |

### Lead

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| title | String | — |
| clientName | String? | — |
| phone | String? | — |
| phoneNormalized | String? | — |
| email | String? | — |
| emailNormalized | String? | — |
| companyName | String? | — |
| companyId | String? | — |
| contactId | String? | — |
| comment | String? | — |
| sourceId | String? | — |
| statusId | String | — |
| responsibleId | String? | — |
| receivedAt | DateTime? | — |
| convertedAt | DateTime? | — |
| deletedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| status | LeadStatus | FK |
| source | LeadSource? | FK |
| responsible | User? | FK |
| company | Company? | FK |
| contact | Contact? | FK |
| deals[] | Deal[] | — |
| activities[] | Activity[] | — |
| integrationRequests[] | IntegrationIdempotency[] | — |

### SalesPipeline

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| isDefault | Boolean | default: false |
| sortOrder | Int | default: 0 |
| deletedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| stages[] | SalesPipelineStage[] | — |
| deals[] | Deal[] | — |

### SalesPipelineStage

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| pipelineId | String | — |
| name | String | — |
| color | String | default: "#94a3b8" |
| sortOrder | Int | default: 0 |
| kind | StageKind | default: OPEN |
| organization | Organization | FK |
| pipeline | SalesPipeline | FK |
| deals[] | Deal[] | — |

### LossReason

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| isActive | Boolean | default: true |
| organization | Organization | FK |
| deals[] | Deal[] | — |

### Deal

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| title | String | — |
| amount | Decimal? | — |
| currency | String | default: "RUB" |
| contactId | String? | — |
| companyId | String? | — |
| responsibleId | String | — |
| pipelineId | String | — |
| stageId | String | — |
| sourceId | String? | — |
| expectedCloseDate | DateTime? | — |
| closedAt | DateTime? | — |
| closeResult | CloseResult? | — |
| lossReasonId | String? | — |
| comment | String? | — |
| leadId | String? | — |
| deletedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| pipeline | SalesPipeline | FK |
| stage | SalesPipelineStage | FK |
| contact | Contact? | FK |
| company | Company? | FK |
| responsible | User | FK |
| source | LeadSource? | FK |
| lossReason | LossReason? | FK |
| lead | Lead? | FK |
| activities[] | Activity[] | — |

### ActivityType

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| code | String | — |
| organization | Organization | FK |
| activities[] | Activity[] | — |

### Activity

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| title | String | — |
| typeId | String | — |
| description | String? | — |
| startAt | DateTime | — |
| endAt | DateTime? | — |
| responsibleId | String | — |
| status | ActivityStatus | default: PLANNED |
| reminderSent | Boolean | default: false |
| reminderAt | DateTime? | — |
| completedAt | DateTime? | — |
| leadId | String? | — |
| dealId | String? | — |
| contactId | String? | — |
| companyId | String? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| type | ActivityType | FK |
| responsible | User | FK |
| lead | Lead? | FK |
| deal | Deal? | FK |
| contact | Contact? | FK |
| company | Company? | FK |

### Comment

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| authorId | String | — |
| entityType | EntityType | — |
| entityId | String | — |
| body | String | — |
| deletedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| updatedAt | DateTime | — |
| organization | Organization | FK |
| author | User | FK |

### Attachment

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| entityType | EntityType | — |
| entityId | String | — |
| fileName | String | — |
| storedName | String | уникальное |
| mimeType | String | — |
| sizeBytes | Int | — |
| uploadedBy | String | — |
| deletedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| uploader | User | FK |

### Notification

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| userId | String | — |
| type | String | — |
| title | String | — |
| body | String? | — |
| entityType | EntityType? | — |
| entityId | String? | — |
| readAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| user | User | FK |

### AuditLog

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| actorUserId | String? | — |
| action | String | — |
| entityType | EntityType? | — |
| entityId | String? | — |
| field | String? | — |
| oldValue | String? | — |
| newValue | String? | — |
| ip | String? | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| actor | User? | FK |

### ApiKey

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| name | String | — |
| keyPrefix | String | — |
| keyHash | String | уникальное |
| isActive | Boolean | default: true |
| rateLimitPerMin | Int | default: 60 |
| lastUsedAt | DateTime? | — |
| createdBy | String | — |
| revokedAt | DateTime? | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| creator | User | FK |
| logs[] | IntegrationLog[] | — |

### IntegrationLog

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| apiKeyId | String? | — |
| ip | String? | — |
| statusCode | Int | — |
| errorCode | String? | — |
| payloadSummary | String? | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| apiKey | ApiKey? | FK |

### IntegrationIdempotency

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| key | String | — |
| leadId | String | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| lead | Lead | FK |

### ContactImport

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| userId | String | — |
| fileName | String | — |
| strategy | ImportStrategy | — |
| mapping | Json | — |
| stats | Json | — |
| errors | Json | — |
| createdAt | DateTime | default: now( |
| organization | Organization | FK |
| user | User | FK |

### CustomField

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| entityType | EntityType | — |
| code | String | — |
| name | String | — |
| type | CustomFieldType | — |
| isRequired | Boolean | default: false |
| sortOrder | Int | default: 0 |
| isActive | Boolean | default: true |
| organization | Organization | FK |
| options[] | CustomFieldOption[] | — |
| values[] | CustomFieldValue[] | — |

### CustomFieldOption

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| fieldId | String | — |
| value | String | — |
| label | String | — |
| sortOrder | Int | default: 0 |
| organization | Organization | FK |
| field | CustomField | FK |

### CustomFieldValue

| Поле | Тип | Примечание |
|---|---|---|
| id | String | PK; default: uuid( |
| organizationId | String | — |
| fieldId | String | — |
| entityId | String | — |
| valueText | String? | — |
| valueNumber | Decimal? | — |
| valueDate | DateTime? | — |
| organization | Organization | FK |
| field | CustomField | FK |

## Перечисления

- **Scope**: ALL, DEPARTMENT, OWN
- **UserPermissionState**: ALLOW, DENY
- **LeadStatusKind**: OPEN, CONVERTED, LOST
- **StageKind**: OPEN, WON, LOST
- **CloseResult**: WON, LOST
- **ActivityStatus**: PLANNED, IN_PROGRESS, DONE, CANCELED
- **EntityType**: LEAD, DEAL, CONTACT, COMPANY, ACTIVITY
- **CustomFieldType**: TEXT, NUMBER, DATE, SELECT, MULTISELECT, CHECKBOX, MONEY
- **DistributionMode**: ROUND_ROBIN, FIXED_USER, MANUAL
- **ImportStrategy**: SKIP, UPDATE, UPSERT

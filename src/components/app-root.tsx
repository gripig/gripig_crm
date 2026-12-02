'use client'

import { useSession, useHasPerm } from '@/hooks/use-session'
import { useHashRoute } from '@/hooks/use-hash-route'
import { AppShell } from '@/components/layout/app-shell'
import { LoginView } from '@/components/views/login-view'
import { ChangePasswordView } from '@/components/views/change-password-view'
import { HomeView } from '@/components/views/home-view'
import { LeadsView } from '@/components/leads/leads-view'
import { LeadCardView } from '@/components/leads/lead-card-view'
import { DealsView } from '@/components/deals/deals-view'
import { DealCardView } from '@/components/deals/deal-card-view'
import { ActivitiesView } from '@/components/activities/activities-view'
import { CalendarView } from '@/components/activities/calendar-view'
import { ContactsView } from '@/components/contacts/contacts-view'
import { ContactCardView } from '@/components/contacts/contact-card-view'
import { CompaniesView } from '@/components/companies/companies-view'
import { CompanyCardView } from '@/components/companies/company-card-view'
import { UsersView } from '@/components/settings/users-view'
import { RolesView } from '@/components/settings/roles-view'
import { RoleEditView } from '@/components/settings/role-edit-view'
import { DepartmentsView } from '@/components/settings/departments-view'
import { OrganizationView } from '@/components/settings/organization-view'
import { LeadStatusesView } from '@/components/settings/lead-statuses-view'
import { PipelinesView } from '@/components/settings/pipelines-view'
import { IntegrationsView } from '@/components/settings/integrations-view'
import { AuditView } from '@/components/settings/audit-view'
import { Skeleton } from '@/components/ui/skeleton'

function NoAccess() {
  return (
    <div className="rounded-lg border bg-muted/30 p-8 text-center">
      <p className="text-lg font-medium">Недостаточно прав</p>
      <p className="mt-1 text-sm text-muted-foreground">
        У вашей учётной записи нет доступа к этому разделу. Обратитесь к суперадминистратору.
      </p>
    </div>
  )
}

function NotFound() {
  return (
    <div className="rounded-lg border bg-muted/30 p-8 text-center">
      <p className="text-lg font-medium">Страница не найдена</p>
      <p className="mt-1 text-sm text-muted-foreground">Проверьте адрес или вернитесь на рабочий стол.</p>
    </div>
  )
}

/** Состояния: загрузка -> логин -> принудительная смена пароля -> приложение */
export function AppRoot() {
  const { data, isLoading } = useSession()
  const hasPerm = useHasPerm()
  const { path, parts } = useHashRoute()
  const canUsers = hasPerm('users', 'view')
  const canSettings = hasPerm('settings', 'view')
  const canContacts = hasPerm('contacts', 'view')
  const canCompanies = hasPerm('companies', 'view')
  const canLeads = hasPerm('leads', 'view')
  const canDeals = hasPerm('deals', 'view')
  const canActivities = hasPerm('calendar', 'view') || hasPerm('activities', 'view')
  const canCalendar = hasPerm('calendar', 'view')

  if (isLoading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-background">
        <div className="w-full max-w-sm space-y-4">
          <Skeleton className="h-8 w-48 mx-auto" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-2/3 mx-auto" />
        </div>
      </div>
    )
  }

  if (!data) return <LoginView />
  if (data.user.mustChangePassword && path !== '/change-password') return <ChangePasswordView forced />
  if (path === '/change-password') return <ChangePasswordView />

  const route = parts[0] ?? ''
  const isAdminSection = route === 'settings'

  function renderSection(): { title: string; content: React.ReactNode } {
    if (!isAdminSection) {
      switch (route) {
        case '':
          return { title: 'Рабочий стол', content: <HomeView /> }
        case 'leads': {
          if (!canLeads) return { title: 'Лиды', content: <NoAccess /> }
          if (parts[1]) return { title: 'Карточка лида', content: <LeadCardView leadId={parts[1]} /> }
          return { title: 'Лиды', content: <LeadsView /> }
        }
        case 'deals': {
          if (!canDeals) return { title: 'Сделки', content: <NoAccess /> }
          if (parts[1]) return { title: 'Карточка сделки', content: <DealCardView dealId={parts[1]} /> }
          return { title: 'Сделки', content: <DealsView /> }
        }
        case 'activities': {
          if (!canActivities) return { title: 'Дела', content: <NoAccess /> }
          return { title: 'Дела', content: <ActivitiesView /> }
        }
        case 'calendar': {
          if (!canCalendar) return { title: 'Календарь', content: <NoAccess /> }
          return { title: 'Календарь', content: <CalendarView /> }
        }
        case 'contacts': {
          if (!canContacts) return { title: 'Контакты', content: <NoAccess /> }
          if (parts[1]) return { title: 'Карточка контакта', content: <ContactCardView contactId={parts[1]} /> }
          return { title: 'Контакты', content: <ContactsView /> }
        }
        case 'companies': {
          if (!canCompanies) return { title: 'Компании', content: <NoAccess /> }
          if (parts[1]) return { title: 'Карточка компании', content: <CompanyCardView companyId={parts[1]} /> }
          return { title: 'Компании', content: <CompaniesView /> }
        }
        default:
          return { title: 'Рабочий стол', content: <NotFound /> }
      }
    }
    switch (parts[1]) {
      case 'users':
        return { title: 'Пользователи', content: canUsers ? <UsersView /> : <NoAccess /> }
      case 'roles':
        if (!canUsers) return { title: 'Роли и права', content: <NoAccess /> }
        if (parts[2]) return { title: 'Роль', content: <RoleEditView roleId={parts[2]} /> }
        return { title: 'Роли и права', content: <RolesView /> }
      case 'departments':
        return { title: 'Отделы', content: canUsers ? <DepartmentsView /> : <NoAccess /> }
      case 'organization':
        return { title: 'Организация', content: canSettings ? <OrganizationView /> : <NoAccess /> }
      case 'lead-statuses':
        return { title: 'Статусы лидов', content: canSettings ? <LeadStatusesView /> : <NoAccess /> }
      case 'pipelines':
        return { title: 'Воронки и причины отказа', content: canSettings ? <PipelinesView /> : <NoAccess /> }
      case 'integrations':
        return { title: 'Интеграции', content: canSettings ? <IntegrationsView /> : <NoAccess /> }
      case 'audit':
        return { title: 'Журнал аудита', content: canSettings ? <AuditView /> : <NoAccess /> }
      default:
        return { title: 'Рабочий стол', content: <NotFound /> }
    }
  }

  const { title, content } = renderSection()
  return <AppShell title={title}>{content}</AppShell>
}

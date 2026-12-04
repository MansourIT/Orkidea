import type { AccountingPreview, AccountingSettings } from '@shared/comptabilite';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type {
  Activity,
  AdminTimesheetBoard,
  AdminTimesheetDetail,
  AdminUser,
  ApiError,
  Client,
  ClientConfig,
  ClientInput,
  BillableItem,
  ContractDetail,
  InvoiceDetail,
  InvoiceSummary,
  ContractSummary,
  ContractTemplateDetail,
  ContractTemplateSummary,
  Entry,
  Intervention,
  OnCallDay,
  Mission,
  PublicValidationView,
  Timesheet,
  TimesheetEvent,
  TimesheetSummary,
  User,
} from '@shared/types';
import type { CompanySettings } from '@shared/company';
import type { CompanyLookup } from '@shared/entreprises';
import type { RoadmapProject } from '@shared/feuille-de-route';
import type { CapacityView } from '@shared/plan-de-charge';
import type { ProjectRequest, ProjectRequestInput, RequestEvent } from '@shared/arbitrage';
import type { CommitteeReport } from '@shared/comite';
import type { Expense, ExpenseInput, ExpenseList } from '@shared/frais';
import type { ReminderPreview, ReminderRun, ReminderSettings, SentReminder } from '@shared/relances';
import type { BudgetLineInput, ProjectCost, ProjectDetail, ProjectInput, ProjectSummary } from '@shared/projets';
import type { InvoiceLine, InvoiceSettings } from '@shared/factures';
import type { AppSettings, MissionCalendarOverrides } from '@shared/settings';

/** Champs modifiables d'une mission (création et modification). */
export interface MissionInput extends MissionCalendarOverrides {
  label: string;
  startDate: string;
  endDate: string | null;
  tjm: number | null;
  clientValidation: boolean;
  validatorName: string | null;
  validatorEmail: string | null;
  onCall: boolean;
  purchaseOrder: string | null;
  onCallDailyRate: number | null;
  onCallHourlyRate: number | null;
  onCallNightPct: number | null;
  onCallWeekendPct: number | null;
  purpose: string | null;
  location: string | null;
  terms: string | null;
  paymentTermsDays: number | null;
}

/** Client HTTP typé de l'API (même origine : cookie de session automatique). */
@Injectable({ providedIn: 'root' })
export class Api {
  private readonly http = inject(HttpClient);

  private get<T>(url: string, params?: Record<string, string>): Promise<T> {
    return firstValueFrom(this.http.get<T>(url, { params }));
  }
  private send<T>(method: 'POST' | 'PUT' | 'PATCH', url: string, body: unknown = {}): Promise<T> {
    return firstValueFrom(this.http.request<T>(method, url, { body }));
  }

  // Authentification
  me = () => this.get<User>('/api/auth/me');
  requestLogin = (email: string) => this.send<{ ok: true }>('POST', '/api/auth/login', { email });
  confirmLogin = (token: string) => this.send<User>('POST', '/api/auth/callback', { token });
  logout = () => this.send<{ ok: true }>('POST', '/api/auth/logout');

  // Consultant
  config = () => this.get<ClientConfig>('/api/config');
  activities = (month?: string) => this.get<Activity[]>('/api/activities', month ? { month } : undefined);
  saveActivityOrder = (ids: string[]) => this.send<{ ok: true }>('PUT', '/api/activities/order', { ids });
  summaries = (from?: string, to?: string) =>
    this.get<TimesheetSummary[]>('/api/timesheets', { ...(from ? { from } : {}), ...(to ? { to } : {}) });
  timesheet = (month: string) => this.get<Timesheet>(`/api/timesheets/${month}`);
  saveTimesheet = (month: string, entries: Entry[], comment: string | null, onCall?: OnCallDay[], interventions?: Intervention[]) =>
    this.send<Timesheet>('PUT', `/api/timesheets/${month}`, { entries, comment, onCall, interventions });
  submitTimesheet = (month: string) => this.send<Timesheet>('POST', `/api/timesheets/${month}/submit`);
  pdfUrl = (month: string) => `/api/timesheets/${month}/pdf`;

  // Valideur client (public)
  validation = (token: string) => this.get<PublicValidationView>(`/api/public/validations/${encodeURIComponent(token)}`);
  decide = (token: string, decision: 'VALIDE' | 'REJETE', comment: string | null) =>
    this.send<{ ok: true }>('POST', `/api/public/validations/${encodeURIComponent(token)}`, { decision, comment });

  // Admin
  board = (month: string) => this.get<AdminTimesheetBoard>('/api/admin/timesheets', { month });
  closeTimesheet = (id: string) => this.send<{ ok: true }>('POST', `/api/admin/timesheets/${id}/close`);
  reopenTimesheet = (id: string, comment?: string) => this.send<{ ok: true }>('POST', `/api/admin/timesheets/${id}/reopen`, { comment });
  resendValidation = (id: string) => this.send<{ ok: true; sent: number }>('POST', `/api/admin/timesheets/${id}/resend`);
  timesheetEvents = (id: string) => this.get<TimesheetEvent[]>(`/api/admin/timesheets/${id}/events`);
  timesheetDetail = (id: string) => this.get<AdminTimesheetDetail>(`/api/admin/timesheets/${id}/detail`);
  closeValidated = (month: string) => firstValueFrom(this.http.post<{ closed: number }>('/api/admin/timesheets/close-validated', {}, { params: { month } }));
  exportUrl = (month: string) => `/api/admin/timesheets/export?month=${month}`;
  adminPdfUrl = (id: string) => `/api/admin/timesheets/${id}/pdf`;
  users = () => this.get<AdminUser[]>('/api/admin/users');
  createUser = (body: { email: string; name: string; role: 'consultant' | 'admin'; qualification?: string | null }) => this.send<{ id: string }>('POST', '/api/admin/users', body);
  updateUser = (id: string, body: Partial<Omit<AdminUser, 'id'>>) => this.send<AdminUser>('PATCH', `/api/admin/users/${id}`, body);
  /** Recherche dans les données publiques des entreprises (Sirene, RNE), via l'API. */
  searchCompanies = (q: string) => this.get<CompanyLookup[]>('/api/admin/companies', { q });
  clients = () => this.get<Client[]>('/api/admin/clients');
  createClient = (body: ClientInput) => this.send<{ id: string }>('POST', '/api/admin/clients', body);
  updateClient = (id: string, body: Partial<ClientInput>) => this.send<Client>('PATCH', `/api/admin/clients/${id}`, body);
  updateActivity = (id: string, body: { label?: string; code?: string; color?: string; active?: boolean }) =>
    this.send<{ id: string; label: string; code: string; color: string; active: boolean }>('PATCH', `/api/admin/activities/${id}`, body);
  missions = () => this.get<Mission[]>('/api/admin/missions');

  // Projets (portefeuille, budget)
  projects = () => this.get<ProjectSummary[]>('/api/admin/projects');
  project = (id: string) => this.get<ProjectDetail>(`/api/admin/projects/${id}`);
  createProject = (body: Partial<ProjectInput> & Pick<ProjectInput, 'name' | 'startDate' | 'endDate'>) => this.send<{ id: string }>('POST', '/api/admin/projects', body);
  updateProject = (id: string, body: Partial<ProjectInput>) => this.send<ProjectDetail>('PATCH', `/api/admin/projects/${id}`, body);
  deleteProject = (id: string) => firstValueFrom(this.http.delete<{ ok: true }>(`/api/admin/projects/${id}`));
  setProjectMissions = (id: string, missionIds: string[]) => this.send<ProjectDetail>('PUT', `/api/admin/projects/${id}/missions`, { missionIds });
  addBudgetLine = (id: string, body: BudgetLineInput) => this.send<ProjectDetail>('POST', `/api/admin/projects/${id}/lines`, body);
  updateBudgetLine = (id: string, lineId: string, body: Partial<BudgetLineInput>) => this.send<ProjectDetail>('PATCH', `/api/admin/projects/${id}/lines/${lineId}`, body);
  deleteBudgetLine = (id: string, lineId: string) => firstValueFrom(this.http.delete<ProjectDetail>(`/api/admin/projects/${id}/lines/${lineId}`));
  addProjectCost = (id: string, body: Omit<ProjectCost, 'id'>) => this.send<ProjectDetail>('POST', `/api/admin/projects/${id}/costs`, body);
  // Notes de frais (consultant)
  expenses = (month: string) => this.get<ExpenseList>(`/api/expenses/${month}`);
  createExpense = (month: string, body: ExpenseInput) => this.send<Expense>('POST', `/api/expenses/${month}`, body);
  updateExpense = (month: string, id: string, body: ExpenseInput) => this.send<Expense>('PUT', `/api/expenses/${month}/${id}`, body);
  deleteExpense = (month: string, id: string) => firstValueFrom(this.http.delete<{ ok: true }>(`/api/expenses/${month}/${id}`));
  uploadReceipt = (month: string, id: string, file: File) =>
    firstValueFrom(this.http.put<Expense>(`/api/expenses/${month}/${id}/receipt`, file, { params: { name: file.name }, headers: { 'content-type': file.type || 'application/octet-stream' } }));
  receiptUrl = (month: string, id: string) => `/api/expenses/${month}/${id}/receipt`;
  // Notes de frais (administration)
  adminExpenses = (timesheetId: string) => this.get<Expense[]>(`/api/admin/expenses/${timesheetId}`);
  adminReceiptUrl = (timesheetId: string, id: string) => `/api/admin/expenses/${timesheetId}/${id}/receipt`;
  accountingSettings = () => this.get<AccountingSettings>('/api/admin/accounting/settings');
  saveAccountingSettings = (body: AccountingSettings) => this.send<AccountingSettings>('PUT', '/api/admin/accounting/settings', body);
  accountingPreview = (from: string, to: string) => this.get<AccountingPreview>('/api/admin/accounting/preview', { from, to });
  accountingExportUrl = (from: string, to: string) => `/api/admin/accounting/export?from=${from}&to=${to}`;
  reminderSettings = () => this.get<ReminderSettings>('/api/admin/reminders/settings');
  saveReminderSettings = (body: ReminderSettings) => this.send<ReminderSettings>('PUT', '/api/admin/reminders/settings', body);
  reminderPreview = () => this.get<ReminderPreview>('/api/admin/reminders/preview');
  runReminders = () => this.send<ReminderRun>('POST', '/api/admin/reminders/run');
  reminderHistory = (limit = 50) => this.get<SentReminder[]>('/api/admin/reminders/history', { limit: String(limit) });
  requestHistory = (limit = 30) => this.get<RequestEvent[]>('/api/admin/project-requests/history', { limit: String(limit) });
  committee = (days: number) => this.get<CommitteeReport>('/api/admin/committee', { days: String(days) });
  committeePdfUrl = (days: number) => `/api/admin/committee/pdf?days=${days}`;
  projectRequests = () => this.get<ProjectRequest[]>('/api/admin/project-requests');
  createProjectRequest = (body: Partial<ProjectRequestInput> & { title: string }) => this.send<ProjectRequest>('POST', '/api/admin/project-requests', body);
  updateProjectRequest = (id: string, body: Partial<ProjectRequestInput>) => this.send<ProjectRequest>('PATCH', `/api/admin/project-requests/${id}`, body);
  decideProjectRequest = (id: string, status: 'NOUVELLE' | 'A_L_ETUDE' | 'REFUSEE', note: string | null = null) =>
    this.send<ProjectRequest>('POST', `/api/admin/project-requests/${id}/decision`, { status, note });
  acceptProjectRequest = (id: string, body: { startDate: string; endDate: string; note: string | null }) =>
    this.send<{ projectId: string }>('POST', `/api/admin/project-requests/${id}/accept`, body);
  deleteProjectRequest = (id: string) => firstValueFrom(this.http.delete<{ ok: true }>(`/api/admin/project-requests/${id}`));
  capacity = (from: string, months: number) => this.get<CapacityView>('/api/admin/projects/capacity', { from, months: String(months) });
  setCapacity = (body: { projectId: string; userId: string; month: string; days: number }) => this.send<{ ok: true }>('PUT', '/api/admin/projects/capacity', body);
  roadmap = () => this.get<RoadmapProject[]>('/api/admin/projects/roadmap');
  addMilestone = (id: string, body: { label: string; date: string }) => this.send<ProjectDetail>('POST', `/api/admin/projects/${id}/milestones`, body);
  updateMilestone = (id: string, milestoneId: string, body: { label?: string; date?: string; done?: boolean }) =>
    this.send<ProjectDetail>('PATCH', `/api/admin/projects/${id}/milestones/${milestoneId}`, body);
  deleteMilestone = (id: string, milestoneId: string) => firstValueFrom(this.http.delete<ProjectDetail>(`/api/admin/projects/${id}/milestones/${milestoneId}`));
  setDependencies = (id: string, dependsOn: string[]) => this.send<ProjectDetail>('PUT', `/api/admin/projects/${id}/dependencies`, { dependsOn });
  deleteProjectCost = (id: string, costId: string) => firstValueFrom(this.http.delete<ProjectDetail>(`/api/admin/projects/${id}/costs/${costId}`));
  createMission = (body: MissionInput & { consultantId: string; clientId: string; color?: string; activities?: string[] }) =>
    this.send<{ id: string }>('POST', '/api/admin/missions', body);
  updateMission = (id: string, body: Partial<MissionInput> & { active?: boolean; color?: string; addActivities?: string[] }) =>
    this.send<Mission>('PATCH', `/api/admin/missions/${id}`, body);
  settings = () => this.get<AppSettings>('/api/admin/settings');
  saveSettings = (s: AppSettings) => this.send<AppSettings>('PUT', '/api/admin/settings', s);
  // Modèles de contrat
  templates = () => this.get<ContractTemplateSummary[]>('/api/admin/contract-templates');
  template = (id: string) => this.get<ContractTemplateDetail>(`/api/admin/contract-templates/${id}`);
  createTemplate = (body: { name: string; description?: string | null; body: string }) => this.send<{ id: string }>('POST', '/api/admin/contract-templates', body);
  updateTemplate = (id: string, body: { name?: string; description?: string | null; archived?: boolean }) =>
    this.send<ContractTemplateDetail>('PATCH', `/api/admin/contract-templates/${id}`, body);
  saveTemplateDraft = (id: string, body: string, baseUpdatedAt: string | null) =>
    this.send<ContractTemplateDetail>('PUT', `/api/admin/contract-templates/${id}/draft`, { body, baseUpdatedAt });
  discardTemplateDraft = (id: string) => firstValueFrom(this.http.delete<ContractTemplateDetail>(`/api/admin/contract-templates/${id}/draft`));
  publishTemplate = (id: string) => this.send<ContractTemplateDetail>('POST', `/api/admin/contract-templates/${id}/publish`);
  templateVersion = (id: string, version: number) => this.get<{ version: number; body: string }>(`/api/admin/contract-templates/${id}/versions/${version}`);

  // Contrats générés
  contracts = (missionId?: string) => this.get<ContractSummary[]>('/api/admin/contracts', missionId ? { missionId } : undefined);
  contract = (id: string) => this.get<ContractDetail>(`/api/admin/contracts/${id}`);
  createContract = (missionId: string, templateId: string) => this.send<{ id: string }>('POST', '/api/admin/contracts', { missionId, templateId });
  saveContractBody = (id: string, body: string, baseUpdatedAt: string) => this.send<ContractDetail>('PUT', `/api/admin/contracts/${id}/body`, { body, baseUpdatedAt });
  resetContract = (id: string) => this.send<ContractDetail>('POST', `/api/admin/contracts/${id}/reset`);
  issueContract = (id: string, baseUpdatedAt: string) => this.send<ContractDetail>('POST', `/api/admin/contracts/${id}/issue`, { baseUpdatedAt });
  cancelContract = (id: string, reason: string) => this.send<ContractDetail>('POST', `/api/admin/contracts/${id}/cancel`, { reason });
  contractPdfUrl = (id: string) => `/api/admin/contracts/${id}/pdf`;
  contractDraftPdfUrl = (id: string) => `/api/admin/contracts/${id}/draft.pdf`;
  contractSignedPdfUrl = (id: string) => `/api/admin/contracts/${id}/signed.pdf`;
  markContractSent = (id: string, comment?: string) => this.send<ContractDetail>('POST', `/api/admin/contracts/${id}/sent`, { comment });
  uploadSignedContract = (id: string, file: Blob, signedOn: string) =>
    firstValueFrom(this.http.put<ContractDetail>(`/api/admin/contracts/${id}/signed`, file, { params: { signedOn }, headers: { 'content-type': 'application/pdf' } }));

  // Facturation
  invoiceSettings = () => this.get<InvoiceSettings>('/api/admin/invoices/settings');
  saveInvoiceSettings = (s: InvoiceSettings) => this.send<InvoiceSettings>('PUT', '/api/admin/invoices/settings', s);
  billable = (month: string) => this.get<BillableItem[]>('/api/admin/invoices/billable', { month });
  invoices = (month?: string) => this.get<InvoiceSummary[]>('/api/admin/invoices', month ? { month } : undefined);
  invoice = (id: string) => this.get<InvoiceDetail>(`/api/admin/invoices/${id}`);
  createInvoice = (missionId: string, month: string) => this.send<{ id: string }>('POST', '/api/admin/invoices', { missionId, month });
  updateInvoice = (id: string, body: { lines?: InvoiceLine[]; notes?: string | null; purchaseOrder?: string | null; baseUpdatedAt: string }) =>
    this.send<InvoiceDetail>('PATCH', `/api/admin/invoices/${id}`, body);
  deleteInvoice = (id: string) => firstValueFrom(this.http.delete<{ ok: true }>(`/api/admin/invoices/${id}`));
  issueInvoice = (id: string, baseUpdatedAt: string) => this.send<InvoiceDetail>('POST', `/api/admin/invoices/${id}/issue`, { baseUpdatedAt });
  markInvoiceSent = (id: string) => this.send<InvoiceDetail>('POST', `/api/admin/invoices/${id}/sent`);
  markInvoicePaid = (id: string, paidOn: string) => this.send<InvoiceDetail>('POST', `/api/admin/invoices/${id}/paid`, { paidOn });
  createCreditNote = (id: string) => this.send<{ id: string }>('POST', `/api/admin/invoices/${id}/credit-note`);
  invoicePdfUrl = (id: string) => `/api/admin/invoices/${id}/pdf`;
  salesJournalUrl = (year: string) => `/api/admin/invoices/journal?year=${year}`;

  company = () => this.get<CompanySettings>('/api/admin/company');
  saveCompany = (c: CompanySettings) => this.send<CompanySettings>('PUT', '/api/admin/company', c);
}

/** Erreur API normalisée (message en français fourni par le serveur). */
export function apiError(err: unknown): ApiError & { status: number } {
  if (err instanceof HttpErrorResponse) {
    const body = err.error as Partial<ApiError> | null;
    if (body && typeof body === 'object' && typeof body.error === 'string') return { ...(body as ApiError), status: err.status };
    if (err.status === 0) return { error: 'Serveur injoignable, vérifiez votre connexion', status: 0 };
    return { error: `Erreur ${err.status}`, status: err.status };
  }
  return { error: 'Erreur inattendue', status: -1 };
}

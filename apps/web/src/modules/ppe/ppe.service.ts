import type {
  MyPpeDto,
  PpeAccessDto,
  PpeAdjustmentRequest,
  PpeCategoryDto,
  PpeCategoryRequest,
  PpeCountsDto,
  PpeIssueDto,
  PpeIssuePageDto,
  PpeIssueRequest,
  PpeIssueResultDto,
  PpeItemDto,
  PpeItemRequest,
  PpeMovementDto,
  PpeReceiptRequest,
  PpeReplaceRequest,
  PpeReturnRequest,
  PpeStockDto,
  PpeWorkerPageDto,
  PpeWorkerRowDto,
  PpeWriteOffRequest,
  UpdatePpeItemRequest,
  WorkforceStatus,
} from '@hse/shared';

import { authorizedBlob, authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

const enc = encodeURIComponent;
const base = (projectId: string) => `/projects/${enc(projectId)}/ppe`;
const issue = (projectId: string, id: string, suffix = '') => `${base(projectId)}/issues/${enc(id)}${suffix}`;

export interface PpeWorkerOption {
  id: string;
  name: string;
  altName: string | null;
  employeeId: string | null;
  employer: string;
  status: WorkforceStatus;
  assigned: boolean;
  medicalExpired: boolean;
}

/** US-091: categories and catalogue (settings). */
export const ppeSettingsService = {
  async categories(): Promise<PpeCategoryDto[]> {
    return (await authorizedRequest<PpeCategoryDto[]>('/ppe-settings/categories')).data;
  },
  async createCategory(body: PpeCategoryRequest): Promise<PpeCategoryDto> {
    return (await authorizedRequest<PpeCategoryDto>('/ppe-settings/categories', { method: 'POST', body })).data;
  },
  async updateCategory(id: string, body: Partial<PpeCategoryRequest>): Promise<PpeCategoryDto> {
    return (await authorizedRequest<PpeCategoryDto>(`/ppe-settings/categories/${enc(id)}`, { method: 'PATCH', body })).data;
  },
  async setCategoryStatus(id: string, status: 'active' | 'retired'): Promise<PpeCategoryDto> {
    return (
      await authorizedRequest<PpeCategoryDto>(
        `/ppe-settings/categories/${enc(id)}/${status === 'retired' ? 'retire' : 'reactivate'}`,
        { method: 'POST' },
      )
    ).data;
  },
  async items(): Promise<PpeItemDto[]> {
    return (await authorizedRequest<PpeItemDto[]>('/ppe-settings/items')).data;
  },
  async createItem(body: PpeItemRequest): Promise<PpeItemDto> {
    return (await authorizedRequest<PpeItemDto>('/ppe-settings/items', { method: 'POST', body })).data;
  },
  async updateItem(id: string, body: UpdatePpeItemRequest): Promise<PpeItemDto> {
    return (await authorizedRequest<PpeItemDto>(`/ppe-settings/items/${enc(id)}`, { method: 'PATCH', body })).data;
  },
  async setItemStatus(id: string, status: 'active' | 'retired'): Promise<PpeItemDto> {
    return (
      await authorizedRequest<PpeItemDto>(`/ppe-settings/items/${enc(id)}/${status === 'retired' ? 'retire' : 'reactivate'}`, {
        method: 'POST',
      })
    ).data;
  },
};

/** PLT-38, US-091 – US-094. */
export const ppeService = {
  async access(projectId: string): Promise<PpeAccessDto> {
    return (await authorizedRequest<PpeAccessDto>(`${base(projectId)}/access`)).data;
  },
  async catalogue(projectId: string): Promise<{ categories: PpeCategoryDto[]; items: PpeItemDto[] }> {
    return (await authorizedRequest<{ categories: PpeCategoryDto[]; items: PpeItemDto[] }>(`${base(projectId)}/catalogue`)).data;
  },
  async counts(projectId: string): Promise<PpeCountsDto> {
    return (await authorizedRequest<PpeCountsDto>(`${base(projectId)}/counts`)).data;
  },
  async stock(projectId: string): Promise<PpeStockDto[]> {
    return (await authorizedRequest<PpeStockDto[]>(`${base(projectId)}/stock`)).data;
  },
  async movements(projectId: string, stockId: string): Promise<PpeMovementDto[]> {
    return (await authorizedRequest<PpeMovementDto[]>(`${base(projectId)}/stock/${enc(stockId)}/movements`)).data;
  },
  async receive(projectId: string, body: PpeReceiptRequest): Promise<PpeStockDto & { movementId: string }> {
    return (
      await authorizedRequest<PpeStockDto & { movementId: string }>(`${base(projectId)}/stock/receipts`, { method: 'POST', body })
    ).data;
  },
  async receiptFile(projectId: string, movementId: string, file: File): Promise<void> {
    const form = new FormData();
    form.append('file', file);
    await authorizedRequest(`${base(projectId)}/stock/movements/${enc(movementId)}/files`, { method: 'POST', body: form });
  },
  async adjust(projectId: string, body: PpeAdjustmentRequest): Promise<PpeStockDto> {
    return (await authorizedRequest<PpeStockDto>(`${base(projectId)}/stock/adjustments`, { method: 'POST', body })).data;
  },
  async writeOff(projectId: string, body: PpeWriteOffRequest): Promise<PpeStockDto> {
    return (await authorizedRequest<PpeStockDto>(`${base(projectId)}/stock/write-offs`, { method: 'POST', body })).data;
  },
  async threshold(projectId: string, stockId: string, threshold: number): Promise<PpeStockDto> {
    return (
      await authorizedRequest<PpeStockDto>(`${base(projectId)}/stock/${enc(stockId)}`, { method: 'PATCH', body: { threshold } })
    ).data;
  },
  async workerOptions(projectId: string, date: string, search = ''): Promise<PpeWorkerOption[]> {
    return (await authorizedRequest<PpeWorkerOption[]>(`${base(projectId)}/worker-options${queryString({ date, search })}`)).data;
  },
  async issues(projectId: string, filters: Record<string, unknown>): Promise<PpeIssuePageDto> {
    return (await authorizedRequest<PpeIssuePageDto>(`${base(projectId)}/issues${queryString(filters)}`)).data;
  },
  async issue(projectId: string, body: PpeIssueRequest): Promise<PpeIssueResultDto> {
    return (await authorizedRequest<PpeIssueResultDto>(`${base(projectId)}/issues`, { method: 'POST', body })).data;
  },
  async receipt(projectId: string, id: string, png: Blob): Promise<PpeIssueDto> {
    const form = new FormData();
    form.append('file', new File([png], 'receipt.png', { type: 'image/png' }));
    return (await authorizedRequest<PpeIssueDto>(issue(projectId, id, '/receipt'), { method: 'POST', body: form })).data;
  },
  receiptImage(projectId: string, id: string): Promise<Blob> {
    return authorizedBlob(issue(projectId, id, '/receipt'));
  },
  async addFile(projectId: string, id: string, file: File): Promise<void> {
    const form = new FormData();
    form.append('file', file);
    await authorizedRequest(issue(projectId, id, '/files'), { method: 'POST', body: form });
  },
  async returnIssue(projectId: string, id: string, body: PpeReturnRequest): Promise<PpeIssueDto> {
    return (await authorizedRequest<PpeIssueDto>(issue(projectId, id, '/return'), { method: 'POST', body })).data;
  },
  async replace(projectId: string, id: string, body: PpeReplaceRequest): Promise<PpeIssueResultDto> {
    return (await authorizedRequest<PpeIssueResultDto>(issue(projectId, id, '/replace'), { method: 'POST', body })).data;
  },
  async voidIssue(projectId: string, id: string, version: number, reason: string): Promise<PpeIssueDto> {
    return (
      await authorizedRequest<PpeIssueDto>(issue(projectId, id, '/void'), { method: 'POST', body: { version, reason } })
    ).data;
  },
  async workers(projectId: string): Promise<PpeWorkerRowDto[]> {
    return (await authorizedRequest<PpeWorkerRowDto[]>(`${base(projectId)}/workers`)).data;
  },
  async worker(projectId: string, memberId: string): Promise<PpeWorkerPageDto> {
    return (await authorizedRequest<PpeWorkerPageDto>(`${base(projectId)}/workers/${enc(memberId)}`)).data;
  },
  async mine(): Promise<MyPpeDto> {
    return (await authorizedRequest<MyPpeDto>('/me/ppe')).data;
  },
};

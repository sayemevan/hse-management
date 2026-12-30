import type {
  CreateDocumentRequest,
  DeletedDocumentPageDto,
  DocumentAccessOptionsDto,
  DocumentAccessRequest,
  DocumentCategoryDto,
  DocumentCategoryRequest,
  DocumentDownloadDto,
  DocumentDto,
  DocumentOptionsDto,
  DocumentPageDto,
  NewVersionRequest,
  RestoredDocumentDto,
  ReuseVersionRequest,
  UpdateDocumentRequest,
} from '@hse/shared';

import { authorizedBlob, authorizedRequest } from '@/modules/auth/auth-session';
import { queryString } from '@/modules/inspections/inspections.service';

/** The API offers the roles and checks them again. */
type WithRoles<T> = Omit<T, 'roles'> & { roles?: string[] };

const enc = encodeURIComponent;

/** T-152: a project's library, or the company library (`null`). The API and the pages agree. */
export type Library = string | null;
export const libraryHref = (library: Library) =>
  library ? `/projects/${enc(library)}/documents` : '/documents';
export const documentHref = (library: Library, id: string) => `${libraryHref(library)}/${enc(id)}`;

const get = async <T>(path: string): Promise<T> => (await authorizedRequest<T>(path)).data;
const send = async <T>(
  path: string,
  body?: unknown,
  method: 'POST' | 'PUT' | 'PATCH' | 'DELETE' = 'POST',
): Promise<T> =>
  (await authorizedRequest<T>(path, { method, ...(body === undefined ? {} : { body }) })).data;
const upload = async <T>(path: string, file: File, data: unknown): Promise<T> => {
  const form = new FormData();
  form.append('file', file);
  form.append('data', JSON.stringify(data));
  return (await authorizedRequest<T>(path, { method: 'POST', body: form })).data;
};
const one = documentHref;

/** US-075 – US-078, US-111, US-112. */
export const documentsService = {
  list: (library: Library, filters: Record<string, unknown>) =>
    get<DocumentPageDto>(`${libraryHref(library)}${queryString(filters)}`),
  options: (library: Library) => get<DocumentOptionsDto>(`${libraryHref(library)}/options`),
  get: (library: Library, id: string) => get<DocumentDto>(one(library, id)),
  create: (library: Library, file: File, body: WithRoles<CreateDocumentRequest>) =>
    upload<DocumentDto>(libraryHref(library), file, body),
  update: (library: Library, id: string, body: UpdateDocumentRequest) =>
    send<DocumentDto>(one(library, id), body, 'PATCH'),
  remove: (library: Library, id: string, version: number, reason: string) =>
    send<null>(one(library, id), { version, reason }, 'DELETE'),
  move: (library: Library, documentIds: string[], folderId: string | null) =>
    send<null>(`${libraryHref(library)}/move`, { documentIds, folderId }),
  addVersion: (library: Library, id: string, file: File, body: NewVersionRequest) =>
    upload<DocumentDto>(`${one(library, id)}/versions`, file, body),
  reuseVersion: (library: Library, id: string, body: ReuseVersionRequest) =>
    send<DocumentDto>(`${one(library, id)}/versions`, body),
  content: (library: Library, id: string, versionId: string, download = false) =>
    authorizedBlob(
      `${one(library, id)}/versions/${enc(versionId)}/content${download ? '?download=true' : ''}`,
    ),
  follow: (library: Library, id: string, on: boolean) =>
    send<null>(`${one(library, id)}/follow`, undefined, on ? 'PUT' : 'DELETE'),
  downloads: async (library: Library, id: string) =>
    (await get<{ downloads: DocumentDownloadDto[] }>(`${one(library, id)}/downloads`)).downloads,
  /** `null`: for a document that is still to be uploaded. */
  accessOptions: (library: Library, id: string | null) =>
    get<DocumentAccessOptionsDto>(
      `${id ? one(library, id) : libraryHref(library)}/access/options`,
    ),
  setAccess: (library: Library, id: string, body: WithRoles<DocumentAccessRequest>) =>
    send<DocumentDto>(`${one(library, id)}/access`, body, 'PUT'),
};

/** US-076. */
export const foldersService = {
  create: (library: Library, name: string, parentId: string | null) =>
    send<unknown>(`${libraryHref(library)}/folders`, { name, parentId }),
  update: (library: Library, id: string, body: { name?: string; parentId?: string | null }) =>
    send<unknown>(`${libraryHref(library)}/folders/${enc(id)}`, body, 'PATCH'),
  remove: (library: Library, id: string) =>
    send<null>(`${libraryHref(library)}/folders/${enc(id)}`, undefined, 'DELETE'),
};

/** US-112: both libraries, for `documents.restore`. */
export const deletedDocumentsService = {
  list: (offset: number) =>
    get<DeletedDocumentPageDto>(`/documents/deleted${queryString({ offset })}`),
  restore: (id: string) => send<RestoredDocumentDto>(`/documents/${enc(id)}/restore`),
};

/** US-076 (O-311): Settings → Document categories. */
export const documentCategoriesService = {
  list: async () =>
    (await get<{ categories: DocumentCategoryDto[] }>('/document-settings/categories')).categories,
  create: (body: DocumentCategoryRequest) =>
    send<DocumentCategoryDto>('/document-settings/categories', body),
  update: (id: string, body: DocumentCategoryRequest) =>
    send<DocumentCategoryDto>(`/document-settings/categories/${enc(id)}`, body, 'PATCH'),
  setStatus: (id: string, status: 'active' | 'retired') =>
    send<DocumentCategoryDto>(
      `/document-settings/categories/${enc(id)}/${status === 'retired' ? 'retire' : 'reactivate'}`,
    ),
};

/** US-075 FR-4: the fingerprint the server keeps; `null` where the browser can't make one. */
export async function checksumOf(file: File): Promise<string | null> {
  try {
    const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    return null;
  }
}

import { z } from "zod";

import type { PersonRefDto } from "../inspections/inspection-contracts";
import { COMPANY_ROLES, PROJECT_ROLES } from "../access/permissions";
import type { ExpiryState } from "../workforce/workforce-rules";

/**
 * Documents (Sprint 17: PLT-43, US-075 – US-078, US-111, US-112; D-80, D-81). A document belongs
 * to the company library or to one project and never moves between them (T-152).
 */

export const DOCUMENT_ACCESS = ["open", "restricted"] as const;
export type DocumentAccessKind = (typeof DOCUMENT_ACCESS)[number];

export const DOCUMENT_FILE_TYPES = ["pdf", "word", "excel", "image"] as const;
export type DocumentFileType = (typeof DOCUMENT_FILE_TYPES)[number];

export const DOCUMENT_SORTS = ["newest", "title", "number"] as const;
export type DocumentSort = (typeof DOCUMENT_SORTS)[number];

const DOCX =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const XLSX =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

/** O-313 (Q-31). */
export const DOCUMENT_FILE_RULES = {
  maxBytes: 20 * 1024 * 1024,
  contentTypes: [
    "application/pdf",
    DOCX,
    XLSX,
    "image/jpeg",
    "image/png",
    "image/webp",
  ],
} as const;

export const DOCUMENT_CONTENT_TYPES: Record<
  DocumentFileType,
  readonly string[]
> = {
  pdf: ["application/pdf"],
  word: [DOCX],
  excel: [XLSX],
  image: ["image/jpeg", "image/png", "image/webp"],
};

export const DOCUMENT_LIMITS = {
  perLibrary: 5000,
  filesPerUpload: 10,
  titleMin: 2,
  titleMax: 150,
  descriptionMax: 1000,
  ownNumberMax: 40,
  tagsMax: 10,
  tagMin: 2,
  tagMax: 30,
  categoriesMax: 50,
  categoryNameMin: 2,
  categoryNameMax: 60,
  foldersMax: 200,
  folderDepth: 3,
  folderNameMax: 80,
  versionsMax: 100,
  noteMin: 3,
  noteMax: 500,
  accessPeopleMax: 50,
  reasonMin: 3,
  reasonMax: 500,
  moveMax: 50,
  /** O-317. */
  recoveryDays: 90,
  /** US-078: the document page lists downloads of the last 12 months. */
  downloadsDays: 365,
  fileNameMax: 150,
} as const;

// ---- Rules shared by the API and the web app ---------------------------------------------------

/** "RMX-02-DOC-0007", or "DOC-0007" in the company library (O-315). */
export function documentReference(
  projectCode: string | null,
  number: number,
): string {
  const own = `DOC-${String(number).padStart(4, "0")}`;
  return projectCode ? `${projectCode}-${own}` : own;
}

export function documentFileType(contentType: string): DocumentFileType {
  return (
    DOCUMENT_FILE_TYPES.find((type) =>
      DOCUMENT_CONTENT_TYPES[type].includes(contentType),
    ) ?? "pdf"
  );
}

/** US-078: `{number} {title} v{version}.{ext}`, without characters that file systems refuse. */
export function documentDownloadName(
  reference: string,
  title: string,
  version: number,
  fileName: string,
): string {
  const extension = fileName.includes(".")
    ? `.${fileName.split(".").pop() ?? ""}`
    : "";
  const tail = ` v${String(version)}${extension}`;
  const stem = `${reference} ${title}`
    .replace(/[\p{Cc}\p{Cf}<>:"/\\|?*]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
  const room = DOCUMENT_LIMITS.fileNameMax - tail.length;
  return `${[...stem].slice(0, room).join("").trimEnd()}${tail}`;
}

/** O-317: the instant after which a deleted document's files are removed. */
export function documentRecoveryEnds(deletedAt: number): number {
  return deletedAt + DOCUMENT_LIMITS.recoveryDays * 86_400_000;
}

/** Whole days left, at least 0. */
export function documentDaysLeft(deletedAt: number, now: number): number {
  return Math.max(
    0,
    Math.ceil((documentRecoveryEnds(deletedAt) - now) / 86_400_000),
  );
}

/** US-075: a title suggested from a file name. */
export function titleFromFileName(name: string): string {
  return name
    .replace(/\.[^.]*$/, "")
    .replace(/[_\s]+/g, " ")
    .trim()
    .slice(0, DOCUMENT_LIMITS.titleMax);
}

// ---- Expiry (Sprint 19, US-074) ---------------------------------------------------------------

export const DOCUMENT_EXPIRY_FILTERS = ["expiring", "expired"] as const;
export type DocumentExpiryFilter = (typeof DOCUMENT_EXPIRY_FILTERS)[number];

/** With a new version: another date, the same date, or none. */
export const DOCUMENT_EXPIRY_MODES = ["set", "keep", "none"] as const;
export type DocumentExpiryMode = (typeof DOCUMENT_EXPIRY_MODES)[number];

/** From 1 January 2000 to 50 years ahead: catches a wrong year, not a real date. */
export function documentExpiryAllowed(
  isoDate: string,
  now: number = Date.now(),
): boolean {
  const last = new Date(now);
  last.setUTCFullYear(last.getUTCFullYear() + 50);
  return (
    isoDate >= "2000-01-01" && isoDate <= last.toISOString().slice(0, 10)
  );
}

// ---- Requests --------------------------------------------------------------------------------

const L = DOCUMENT_LIMITS;
const optionalText = (max: number, min = 0) =>
  z
    .string()
    .trim()
    .max(max, "tooLong")
    .refine((value) => value === "" || value.length >= min, "tooShort")
    .transform((value) => (value === "" ? null : value))
    .nullable()
    .optional();
const version = z.number().int().min(1);
/** The last day the document is valid (T-186). */
const expiryDate = z.iso
  .date("checkDate")
  .refine((value) => documentExpiryAllowed(value), "checkDate");
const expiresOn = expiryDate.nullable().optional();
/** US-074 FR-1. Left out (an app from before Sprint 19) = the document keeps its date. */
const expiry = z
  .object({ mode: z.enum(DOCUMENT_EXPIRY_MODES), on: expiryDate.optional() })
  .refine((value) => value.mode !== "set" || value.on !== undefined, {
    path: ["on"],
    message: "required",
  })
  .optional();
const title = z
  .string()
  .trim()
  .min(L.titleMin, "tooShort")
  .max(L.titleMax, "tooLong");
const tags = z
  .array(z.string().trim().min(L.tagMin, "tooShort").max(L.tagMax, "tooLong"))
  .max(L.tagsMax, "tooMany")
  .transform((values) => {
    const seen = new Set<string>();
    return values.filter((value) => {
      const key = value.toLocaleLowerCase("en");
      return seen.has(key) ? false : (seen.add(key), true);
    });
  });
const roles = z
  .array(z.enum(COMPANY_ROLES))
  .max(COMPANY_ROLES.length)
  .transform((values) => [...new Set(values)]);
const userIds = z
  .array(z.uuid())
  .max(L.accessPeopleMax, "tooMany")
  .transform((values) => [...new Set(values)]);

const accessFields = {
  access: z.enum(DOCUMENT_ACCESS),
  /** Project roles in a project, company roles in the company library (O-316). */
  roles: roles.default([]),
  userIds: userIds.default([]),
  /** US-112 FR-3: restricted with no role and no person, on purpose. */
  managersOnly: z.boolean().default(false),
};
const accessNamed = (value: {
  access: DocumentAccessKind;
  roles: readonly string[];
  userIds: readonly string[];
  managersOnly: boolean;
}) =>
  value.access === "open" ||
  value.managersOnly ||
  value.roles.length > 0 ||
  value.userIds.length > 0;

/** The `data` field (JSON) beside `file` in `POST L`. */
export const createDocumentRequestSchema = z
  .object({
    title,
    categoryId: z.uuid(),
    folderId: z.uuid().nullable().optional(),
    ownNumber: optionalText(L.ownNumberMax),
    description: optionalText(L.descriptionMax),
    tags: tags.default([]),
    expiresOn,
    ...accessFields,
    access: z.enum(DOCUMENT_ACCESS).default("open"),
  })
  .refine(accessNamed, { path: ["roles"], message: "accessEmpty" });
export type CreateDocumentRequest = z.input<typeof createDocumentRequestSchema>;

export const updateDocumentRequestSchema = z.object({
  version,
  title: title.optional(),
  categoryId: z.uuid().optional(),
  folderId: z.uuid().nullable().optional(),
  ownNumber: optionalText(L.ownNumberMax),
  description: optionalText(L.descriptionMax),
  tags: tags.optional(),
  expiresOn,
});
export type UpdateDocumentRequest = z.input<typeof updateDocumentRequestSchema>;

const note = z
  .string()
  .trim()
  .min(L.noteMin, "tooShort")
  .max(L.noteMax, "tooLong");
/** The `data` field (JSON) beside `file` in `POST L/{id}/versions`. */
export const newVersionRequestSchema = z.object({ version, note, expiry });
export type NewVersionRequest = z.input<typeof newVersionRequestSchema>;

/** The JSON body of `POST L/{id}/versions`: use an old version again (US-111). */
export const reuseVersionRequestSchema = z.object({
  version,
  reuse: z.uuid(),
  note: optionalText(L.noteMax, L.noteMin),
  expiry,
});
export type ReuseVersionRequest = z.input<typeof reuseVersionRequestSchema>;

export const documentAccessRequestSchema = z
  .object({ version, ...accessFields })
  .refine(accessNamed, { path: ["roles"], message: "accessEmpty" });
export type DocumentAccessRequest = z.input<typeof documentAccessRequestSchema>;

export const deleteDocumentRequestSchema = z.object({
  version,
  reason: z
    .string()
    .trim()
    .min(L.reasonMin, "tooShort")
    .max(L.reasonMax, "tooLong"),
});

export const moveDocumentsRequestSchema = z.object({
  documentIds: z
    .array(z.uuid())
    .min(1)
    .max(L.moveMax, "tooMany")
    .transform((values) => [...new Set(values)]),
  folderId: z.uuid().nullable(),
});

const folderName = z
  .string()
  .trim()
  .min(1, "required")
  .max(L.folderNameMax, "tooLong");
export const createFolderRequestSchema = z.object({
  name: folderName,
  parentId: z.uuid().nullable().optional(),
});
export const updateFolderRequestSchema = z
  .object({
    name: folderName.optional(),
    parentId: z.uuid().nullable().optional(),
  })
  .refine(
    (value) => value.name !== undefined || value.parentId !== undefined,
    "required",
  );

export const documentCategoryRequestSchema = z
  .object({
    nameEn: optionalText(L.categoryNameMax, L.categoryNameMin),
    nameAr: optionalText(L.categoryNameMax, L.categoryNameMin),
    position: z.number().int().min(1).max(1000).optional(),
  })
  .superRefine((value, ctx) => {
    if (!value.nameEn && !value.nameAr)
      ctx.addIssue({ code: "custom", path: ["nameEn"], message: "required" });
  });
export type DocumentCategoryRequest = z.input<
  typeof documentCategoryRequestSchema
>;

export const documentListQuerySchema = z.object({
  /** The open folder; left out = the top level. Ignored when a filter or search is active. */
  folder: z.uuid().optional(),
  category: z.uuid().optional(),
  tag: z.string().trim().min(1).max(L.tagMax).optional(),
  type: z.enum(DOCUMENT_FILE_TYPES).optional(),
  uploader: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  access: z.enum(DOCUMENT_ACCESS).optional(),
  expiry: z.enum(DOCUMENT_EXPIRY_FILTERS).optional(),
  /** US-075 FR-4: documents of the library with the same file. */
  checksum: z
    .string()
    .regex(/^[0-9a-f]{64}$/)
    .optional(),
  search: z.string().trim().max(100).optional(),
  sort: z.enum(DOCUMENT_SORTS).default("newest"),
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});
export type DocumentListQuery = z.output<typeof documentListQuerySchema>;

export const deletedDocumentsQuerySchema = z.object({
  offset: z.coerce.number().int().min(0).max(100000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

/** Roles offered for a restriction: project roles in a project, company roles otherwise. */
export function documentAccessRoles(inProject: boolean): readonly string[] {
  return inProject ? PROJECT_ROLES : COMPANY_ROLES;
}

// ---- Responses -------------------------------------------------------------------------------

export interface DocumentCategoryRefDto {
  id: string;
  nameEn: string | null;
  nameAr: string | null;
}

export interface DocumentCategoryDto extends DocumentCategoryRefDto {
  status: "active" | "retired";
  position: number;
  /** Documents that use it, deleted ones included. */
  documents: number;
}

export interface DocumentFolderDto {
  id: string;
  parentId: string | null;
  name: string;
  /** Visible documents directly inside. */
  documents: number;
}

export interface DocumentSummaryDto {
  id: string;
  projectId: string | null;
  reference: string;
  ownNumber: string | null;
  title: string;
  category: DocumentCategoryRefDto;
  folder: { id: string; name: string } | null;
  tags: string[];
  access: DocumentAccessKind;
  /** The current version. */
  versionId: string;
  versionNumber: number;
  fileType: DocumentFileType;
  sizeBytes: number;
  versionBy: PersonRefDto | null;
  versionAt: number;
  /** `YYYY-MM-DD`, or null; the state in the company's time zone (US-074). */
  expiresOn: string | null;
  expiryState: ExpiryState;
  can: { update: boolean; manage: boolean };
}

export interface DocumentLibraryAccessDto {
  upload: boolean;
  manage: boolean;
  restore: boolean;
}

export interface DocumentPageDto {
  items: DocumentSummaryDto[];
  total: number;
  /** Folders of the open level; empty when a filter or search covers all folders. */
  folders: DocumentFolderDto[];
  /** From the top level to the open folder. */
  path: { id: string; name: string }[];
  access: DocumentLibraryAccessDto;
}

export interface DocumentOptionsDto {
  /** Active and retired; only active ones are offered for a new document. */
  categories: DocumentCategoryRefDto[];
  retiredCategories: DocumentCategoryRefDto[];
  folders: DocumentFolderDto[];
  /** Tags and uploaders of the documents the reader sees. */
  tags: string[];
  uploaders: PersonRefDto[];
  /** O-310 "Kept elsewhere": null when the reader may not open it. */
  elsewhere: {
    emergencyPlan: { revision: number; href: string } | null;
    riskAssessments: { approved: number; href: string } | null;
  };
  access: DocumentLibraryAccessDto;
}

export interface DocumentVersionDto {
  id: string;
  number: number;
  note: string | null;
  /** The number of the version whose file was used again. */
  reusedFrom: number | null;
  fileName: string;
  fileType: DocumentFileType;
  contentType: string;
  sizeBytes: number;
  createdBy: PersonRefDto | null;
  createdAt: number;
}

export interface DocumentAccessListDto {
  roles: string[];
  people: { id: string; name: string; hasLibraryAccess: boolean }[];
}

export interface DocumentDto extends DocumentSummaryDto {
  projectCode: string | null;
  projectName: string | null;
  description: string | null;
  createdBy: PersonRefDto | null;
  createdAt: number;
  /** Newest first. */
  versions: DocumentVersionDto[];
  following: boolean;
  /** `.manage` holders only. */
  restriction: DocumentAccessListDto | null;
  /** Restricted documents: the managers who see it too (`.manage` holders only). */
  managers: string[];
  /** An archived project: reading only. */
  locked: boolean;
  /** The record version, for changes. */
  version: number;
}

export interface DocumentAccessOptionsDto {
  roles: string[];
  people: PersonRefDto[];
  managers: string[];
}

export interface DocumentDownloadDto {
  id: string;
  person: PersonRefDto | null;
  versionNumber: number | null;
  at: number;
}

export interface DeletedDocumentDto {
  id: string;
  reference: string;
  title: string;
  projectId: string | null;
  projectCode: string | null;
  projectName: string | null;
  versions: number;
  deletedBy: PersonRefDto | null;
  deletedAt: number;
  reason: string;
  daysLeft: number;
  filesRemoved: boolean;
  /** False after the recovery period or while the project is archived. */
  canRestore: boolean;
}

export interface DeletedDocumentPageDto {
  items: DeletedDocumentDto[];
  total: number;
}

export interface RestoredDocumentDto {
  id: string;
  href: string;
  /** The own number that is in use by now and was dropped. */
  droppedOwnNumber: string | null;
  /** Its folder is gone, so it is on the top level. */
  movedToTop: boolean;
}

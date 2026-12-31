import { z } from 'zod';

import { phoneSchema } from '../contact/phone';
import { fullNameSchema, USER_LIMITS } from './user-contracts';

/** What an administrator may do with a user (US-082, US-115). */
export const USER_ACTIONS = [
  'edit',
  'suspend',
  'reactivate',
  'archive',
  'restore',
  'unlock',
  'reset_password',
  'end_sessions',
] as const;
export type UserAction = (typeof USER_ACTIONS)[number];

/** Statuses an administrator sees and acts on (US-082 FR-10). */
export const USER_EXPECTED_STATUSES = ['active', 'suspended', 'archived'] as const;

const expectedStatus = z.enum(USER_EXPECTED_STATUSES);

export const endAccessRequestSchema = z.object({
  reason: z.string().trim().min(USER_LIMITS.reasonMin).max(USER_LIMITS.reasonMax),
  expectedStatus,
});
export type EndAccessRequest = z.input<typeof endAccessRequestSchema>;

export const giveAccessRequestSchema = z.object({ expectedStatus });
export type GiveAccessRequest = z.input<typeof giveAccessRequestSchema>;

export const updateUserDetailsRequestSchema = z
  .object({ fullName: fullNameSchema.optional(), phone: phoneSchema.nullable().optional() })
  .refine((value) => value.fullName !== undefined || value.phone !== undefined);
export type UpdateUserDetailsRequest = z.input<typeof updateUserDetailsRequestSchema>;

export const adminPasswordResetRequestSchema = z.object({ blockCurrent: z.boolean() });
export type AdminPasswordResetRequest = z.input<typeof adminPasswordResetRequestSchema>;

export interface AdminPasswordResetDto {
  /** Masked, e.g. `s•••@example.com`. */
  sentTo: string;
}

/** One kind of open work, by project (US-082 FR-7). */
export interface OpenWorkGroupDto {
  total: number;
  projects: { id: string; code: string; count: number }[];
}

export interface UserOpenWorkDto {
  actions: OpenWorkGroupDto;
  inspections: OpenWorkGroupDto;
  investigations: OpenWorkGroupDto;
}

/** A signed-in device as an administrator sees it: no IP address (US-115 FR-6). */
export interface UserDeviceDto {
  id: string;
  deviceLabel: string;
  browser: string;
  lastActivityAt: number;
}

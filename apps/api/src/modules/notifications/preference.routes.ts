import { notificationPreferencesRequestSchema, resolvePreferences } from '@hse/shared';
import { Hono } from 'hono';

import { authenticate } from '../../core/auth/authenticate.middleware';
import type { AppEnv } from '../../core/context/app-context';
import { requestMeta } from '../../core/http/request-meta';
import { ok } from '../../core/http/response';
import { validate } from '../../core/http/validation';
import { createDatabase } from '../../database/client';
import { UnitOfWork } from '../../database/unit-of-work';
import { AuditLogService } from '../../platform/audit-log';
import { NotificationPreferences } from '../../platform/notification';
import { requireCompanyPermission, validateIdentitySession } from '../identity';
import { companyOf } from './notification.routes';

const signedIn = authenticate(validateIdentitySession);

/** `/api/v1/me/notification-preferences` — PLT-48. The reader's own; not audited. */
export const notificationPreferenceRoutes = new Hono<AppEnv>()
  .get('/notification-preferences', signedIn, async (c) =>
    ok(
      c,
      await new NotificationPreferences(createDatabase(c.env.DB)).forUser(
        c.get('principal').userId,
        companyOf(c).id,
      ),
    ),
  )
  .put(
    '/notification-preferences',
    signedIn,
    validate('json', notificationPreferencesRequestSchema),
    async (c) => {
      const db = createDatabase(c.env.DB);
      const { userId } = c.get('principal');
      const companyId = companyOf(c).id;
      const preferences = new NotificationPreferences(db);
      await new UnitOfWork(db)
        .add(...(await preferences.saveOwn(userId, companyId, c.req.valid('json').items)))
        .commit();
      return ok(c, await preferences.forUser(userId, companyId));
    },
  );

/** `/api/v1/company/notification-defaults` — PLT-48 (O-377). */
export const notificationDefaultRoutes = new Hono<AppEnv>()
  .get(
    '/notification-defaults',
    signedIn,
    requireCompanyPermission('company.settings.edit'),
    async (c) =>
      ok(
        c,
        resolvePreferences(
          await new NotificationPreferences(createDatabase(c.env.DB)).company(companyOf(c).id),
        ),
      ),
  )
  .put(
    '/notification-defaults',
    signedIn,
    requireCompanyPermission('company.settings.edit'),
    validate('json', notificationPreferencesRequestSchema),
    async (c) => {
      const db = createDatabase(c.env.DB);
      const { userId } = c.get('principal');
      const companyId = companyOf(c).id;
      const { statements, before, after } = await new NotificationPreferences(db).saveCompany(
        companyId,
        userId,
        c.req.valid('json').items,
      );
      const values = (rows: typeof before) =>
        Object.fromEntries(
          rows.flatMap((row, index) => [
            ...(before[index]?.inApp === after[index]?.inApp
              ? []
              : [[`${row.category}.inApp`, row.inApp]]),
            ...(before[index]?.email === after[index]?.email
              ? []
              : [[`${row.category}.email`, row.email]]),
          ]),
        );
      const newValue = values(after);
      if (Object.keys(newValue).length > 0)
        await new UnitOfWork(db)
          .add(
            ...statements,
            new AuditLogService(db, requestMeta(c)).entry({
              action: 'company.notification_defaults.updated',
              actorUserId: userId,
              companyId,
              entityType: 'company',
              entityId: companyId,
              oldValue: values(before),
              newValue,
            }),
          )
          .commit();
      return ok(c, after, { message: 'Preferences saved' });
    },
  );

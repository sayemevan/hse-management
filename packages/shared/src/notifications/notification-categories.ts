import type { NotificationCategory } from './notification-registry';

/** The names of the categories, for the app and the emails (PLT-48). */
export const NOTIFICATION_CATEGORY_NAMES: Record<NotificationCategory, { en: string; ar: string }> =
  {
    urgent: { en: 'Urgent', ar: 'عاجل' },
    tasks: { en: 'My tasks', ar: 'مهامي' },
    reminders: { en: 'Reminders', ar: 'التذكيرات' },
    updates: { en: 'Updates', ar: 'المستجدات' },
    comments: { en: 'Comments', ar: 'التعليقات' },
    access: { en: 'Access', ar: 'الوصول' },
    administration: { en: 'Administration', ar: 'الإدارة' },
    subscription: { en: 'Subscription', ar: 'الاشتراك' },
    reports: { en: 'Reports', ar: 'التقارير' },
  };

export function notificationCategoryName(category: NotificationCategory, locale: string): string {
  return NOTIFICATION_CATEGORY_NAMES[category][locale.startsWith('ar') ? 'ar' : 'en'];
}

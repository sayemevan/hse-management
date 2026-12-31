'use client';

import { type NotificationCategory, notificationCategoryName } from '@hse/shared';
import {
  BellRing,
  ClipboardCheck,
  Clock,
  CreditCard,
  FileText,
  KeyRound,
  type LucideIcon,
  MessageSquare,
  Settings,
  Siren,
} from 'lucide-react';
import { useLocale } from 'next-intl';

import { cn } from '@/utils/cn';

const ICONS: Record<NotificationCategory, LucideIcon> = {
  urgent: Siren,
  tasks: ClipboardCheck,
  reminders: Clock,
  updates: BellRing,
  comments: MessageSquare,
  access: KeyRound,
  administration: Settings,
  subscription: CreditCard,
  reports: FileText,
};

export function CategoryIcon({
  category,
  className,
}: {
  category: NotificationCategory;
  className?: string;
}) {
  const Icon = ICONS[category];
  return <Icon aria-hidden className={className ?? 'size-4 shrink-0'} />;
}

/** US-071: a word with an icon; "Urgent" stands out, and never by its colour alone. */
export function CategoryLabel({ category }: { category: NotificationCategory }) {
  const locale = useLocale();
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1',
        category === 'urgent' && 'rounded-full bg-danger px-2 font-semibold text-white',
      )}
    >
      <CategoryIcon category={category} />
      {notificationCategoryName(category, locale)}
    </span>
  );
}

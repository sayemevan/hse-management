'use client';

import { cn } from '@/utils/cn';

/** Tabs of a page; they scroll sideways on a phone. */
export function TabList<T extends string>({
  label,
  tabs,
  value,
  onChange,
}: {
  label: string;
  tabs: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
}) {
  return (
    <div className="-mx-4 overflow-x-auto px-4">
      <div className="flex min-w-max border-b border-border" role="tablist" aria-label={label}>
        {tabs.map((tab) => (
          <button
            key={tab.value}
            type="button"
            role="tab"
            aria-selected={tab.value === value}
            onClick={() => {
              onChange(tab.value);
            }}
            className={cn(
              'min-h-12 border-b-2 px-4 font-medium',
              tab.value === value
                ? 'border-primary text-primary'
                : 'border-transparent text-muted-foreground',
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>
    </div>
  );
}

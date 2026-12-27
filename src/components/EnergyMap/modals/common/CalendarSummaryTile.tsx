import React from 'react';
import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';

interface CalendarSummaryTileProps {
  icon: LucideIcon;
  label: string;
  children: ReactNode;
}

export const CalendarSummaryTile = ({
  icon: Icon,
  label,
  children,
}: CalendarSummaryTileProps) => (
  <div className="bg-surface rounded-lg p-2 border border-border/60 flex flex-col justify-center">
    <p className="flex items-center gap-1 text-[11px] text-muted mb-0.5 truncate">
      <Icon size={12} className="shrink-0" />
      {label}
    </p>
    {children}
  </div>
);

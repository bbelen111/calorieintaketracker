import { CalendarDays } from 'lucide-react';

/** The blue calendar-icon pill shown beside dates in modal headers. */
export const CalendarDateChip = ({ label }: { label: string }) => (
  <span className="inline-flex items-center gap-1 rounded-full border border-accent-blue/20 bg-accent-blue/10 px-2.5 py-0.5 text-[10px] font-semibold text-accent-blue">
    <CalendarDays size={11} aria-hidden="true" />
    {label}
  </span>
);

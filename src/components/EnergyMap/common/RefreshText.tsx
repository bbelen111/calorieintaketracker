import { useContentRefresh } from '../../../hooks/useContentRefresh.ts';

interface RefreshTextProps {
  text: string;
  className?: string;
}

/**
 * Text that marks its own change with the app's short refresh (fade, 2px rise)
 * instead of switching between two frames. Still on first mount.
 */
export const RefreshText = ({
  text,
  className = 'inline-block',
}: RefreshTextProps) => (
  <span ref={useContentRefresh<HTMLSpanElement>(text)} className={className}>
    {text}
  </span>
);

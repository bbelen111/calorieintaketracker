interface StackedHeadlineProps {
  value: string;
  /** The unit's two lines: `days` over `logged`. */
  lines: readonly [string, string];
  testId?: string;
}

/**
 * A card's big number with a two-line unit beside it ("days / logged"). The
 * unit column is centred against the number's height and keeps its lines tight,
 * so it reads as one block at any text size.
 */
export const StackedHeadline = ({
  value,
  lines,
  testId,
}: StackedHeadlineProps) => (
  <span data-testid={testId} className="flex items-stretch justify-end gap-1.5">
    <span className="text-4xl font-bold leading-none text-foreground">
      {value}
    </span>
    <span
      aria-hidden="true"
      className="flex flex-col justify-center gap-1 text-left text-[11px] font-medium leading-none text-muted"
    >
      <span>{lines[0]}</span>
      <span>{lines[1]}</span>
    </span>
  </span>
);

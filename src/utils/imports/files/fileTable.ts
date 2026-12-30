/** One list from a file, with its header row split off (pure). */
export interface FileTable {
  /** The file or sheet name, shown to the user. */
  name: string;
  headers: string[];
  rows: string[][];
}

const DATE_LIKE = /^\d{1,4}[-/.]\d{1,2}[-/.]\d{1,4}/;

/**
 * Finds the header: the first line that is not a title above the list. A list
 * that starts with data gets "Column 1", "Column 2". `null` without any data.
 */
export const toFileTable = (
  name: string,
  rows: readonly string[][]
): FileTable | null => {
  const width = rows.reduce((max, row) => Math.max(max, row.length), 0);
  const filled = (row: readonly string[]) => row.filter(Boolean).length;
  // A title line fills one cell of a list that is wider.
  const start = rows.findIndex((row) => filled(row) > 1 || width === 1);
  const first = rows[start];
  if (!first || width < 2) {
    return null;
  }
  const isData = first.some((cell) => DATE_LIKE.test(cell));
  const headers = Array.from({ length: width }, (_, index) =>
    isData ? `Column ${index + 1}` : first[index] || `Column ${index + 1}`
  );
  const data = rows.slice(isData ? start : start + 1);
  return data.length > 0 ? { name, headers, rows: data } : null;
};

export const getColumn = (
  { rows }: FileTable,
  index: number | undefined
): string[] =>
  index === undefined
    ? []
    : rows.map((row) => row[index] ?? '').filter((value) => value !== '');

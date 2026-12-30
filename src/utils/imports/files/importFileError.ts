/** A file that cannot be imported; `message` is shown to the user as it is. */
export class ImportFileError extends Error {
  override name = 'ImportFileError';
}

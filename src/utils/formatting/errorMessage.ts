/** The text of whatever was thrown; a plugin may reject with a plain object. */
export const getErrorMessage = (error: unknown): string => {
  const message = Object(error).message;
  return typeof message === 'string' ? message : String(error);
};

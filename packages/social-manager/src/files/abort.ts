/** True for the error a cancelled upload or request ends with. */
export const isAbort = (error: unknown): boolean => error instanceof DOMException && error.name === 'AbortError';

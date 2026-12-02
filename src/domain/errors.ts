/**
 * Domain-specific error type and user-facing error message normalization.
 */
/**
 * Expected business-rule or validation error that can be shown safely to the user.
 */
export class DomainError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DomainError'
  }
}

/**
 * Converts an unknown thrown value into a readable message, using a fallback when needed.
 */
export function errorText(error: unknown, fallback: string): string {
  return error instanceof DomainError ? error.message : fallback
}

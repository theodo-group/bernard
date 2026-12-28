import { z } from 'zod'

export function thrownMessage(error: unknown): string {
  if (error instanceof z.ZodError) {
    return z.prettifyError(error)
  }
  return error instanceof Error ? error.message : String(error)
}

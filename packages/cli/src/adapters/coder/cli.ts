import { type Exec, type ExecOptions, exec } from '#cli/processes/process.ts'

/** A `coder` command that failed. */
export class CoderError extends Error {}

/** A workspace whose build outlasts its timeout: the run stops instead of trying again. */
export class WorkspaceTimeoutError extends Error {}

export async function coder(args: string[], options: Pick<ExecOptions, 'env'> = {}): Promise<Exec> {
  const result = await exec('coder', { args, ...options })
  if (result.code !== 0) {
    throw new CoderError(`coder ${args[0]} failed: ${failure(result.stderr)}`)
  }
  return result
}

// Warning: `coder` prints its notice on every call made with CODER_DISABLE_DIRECT_CONNECTIONS; it is never the failure.
export const failure = (stderr: string) =>
  stderr
    .split('\n')
    .filter((line) => line.trim() && !/\[(debu|info)\]/.test(line) && line.trim() !== 'Direct connections disabled.')
    .slice(-6)
    .join('\n')

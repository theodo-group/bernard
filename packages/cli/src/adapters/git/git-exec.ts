import { type Exec, exec } from '#cli/processes/process.ts'
import { redactUserinfo } from '#cli/secrets.ts'
import { spoken } from '#cli/time.ts'

const GIT_TIMEOUT = 5 * 60_000

// Warning: git's messages are matched as text, so they must not be translated.
// biome-ignore lint/style/noProcessEnv: git keeps the machine's environment, in English
const ENGLISH = { ...process.env, LC_ALL: 'C' }

export const git = (cwd: string, args: string[]): Promise<Exec> =>
  exec('git', { args, cwd, timeout: GIT_TIMEOUT, env: ENGLISH })

export const bash = (cwd: string, { script, stdin }: { script: string; stdin?: string }): Promise<Exec> =>
  exec('bash', {
    args: ['-c', `set -euo pipefail\n${script}`],
    cwd,
    timeout: GIT_TIMEOUT,
    env: ENGLISH,
    ...(stdin !== undefined && { stdin }),
  })

export function failureOf({ code, stderr, timedOut }: Exec): string {
  return timedOut ? `timed out after ${spoken(GIT_TIMEOUT)}` : redactUserinfo(stderr.trim() || `exit code ${code}`)
}

export async function succeeded(run: Promise<Exec>): Promise<string> {
  const result = await run
  if (result.code !== 0 || result.timedOut) {
    throw new Error(failureOf(result))
  }
  return result.stdout
}

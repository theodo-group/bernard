import { readEnv } from '@bernard/contracts/env'
import { githubToken } from '#cli/credentials/credentials.ts'
import { GITHUB_TRACKER_ENV } from './env.ts'

const DEFAULT_HOST = 'github.com'

function hostOf(apiUrl: string | undefined): string | undefined {
  if (!apiUrl) {
    return DEFAULT_HOST
  }
  try {
    const { hostname } = new URL(apiUrl)
    return hostname === `api.${DEFAULT_HOST}` ? DEFAULT_HOST : hostname.replace(/^api\./, '')
  } catch {
    return undefined
  }
}

/**
 * The token the tracker signs in with: `GH_TOKEN`, else the one of `gh auth token` for the host `GITHUB_API_URL` names
 * (github.com by default). A token of another host is never sent to the API.
 *
 * Warning: it is never set in `env`, which the sessions and `gh` inherit: `gh` reads `GH_TOKEN` before its own login,
 * and would keep a token that expires after the login is renewed. The records redact it by its shape (ADR-0042).
 */
export async function signInToken(env: Record<string, string | undefined>): Promise<string | undefined> {
  const { token, apiUrl } = readEnv(GITHUB_TRACKER_ENV, env)
  if (token) {
    return token
  }
  const hostname = hostOf(apiUrl)
  if (hostname === undefined) {
    return undefined
  }
  return githubToken({ interactive: false, say: () => undefined, hostname }).catch(() => undefined)
}

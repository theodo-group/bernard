import { githubToken } from '#cli/credentials.ts'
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
 * Warning: takes the token of `gh auth token` for the host `GITHUB_API_URL` names (github.com by default) when
 * `GH_TOKEN` is unset or empty and `gh` is signed in to it, and sets it in `env`: the run redacts the secrets it reads
 * from that same environment. A token of another host is never sent to the API.
 */
export async function signInToken(env: Record<string, string | undefined>): Promise<void> {
  if (env[GITHUB_TRACKER_ENV.token.name]) {
    return
  }
  const hostname = hostOf(env[GITHUB_TRACKER_ENV.apiUrl.name])
  if (hostname === undefined) {
    return
  }
  const token = await githubToken({ interactive: false, say: () => undefined, hostname }).catch(() => undefined)
  if (token) {
    env[GITHUB_TRACKER_ENV.token.name] = token
  }
}

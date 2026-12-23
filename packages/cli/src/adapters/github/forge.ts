import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import {
  type Check,
  type CheckState,
  type Forge,
  type ForgeContext,
  ForgeError,
  forgeError,
  type ReviewThread,
} from '#cli/forges/forge.ts'
import { createGh } from './gh.ts'

const FAILED = ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'STARTUP_FAILURE', 'STALE']
// GitHub counts a skipped or neutral check as passing.
const PASSED = ['SUCCESS', 'SKIPPED', 'NEUTRAL']

const THREADS = `query($owner: String!, $repo: String!, $number: Int!, $endCursor: String) {
  repository(owner: $owner, name: $repo) {
    pullRequest(number: $number) {
      reviewThreads(first: 100, after: $endCursor) {
        pageInfo { hasNextPage endCursor }
        nodes { isResolved path line comments(first: 100) { nodes { body authorAssociation } } }
      }
    }
  }
}`

const ThreadPages = z.array(
  z.object({
    data: z.object({
      repository: z.object({
        pullRequest: z.object({
          reviewThreads: z.object({
            nodes: z.array(
              z.object({
                isResolved: z.boolean(),
                path: z.string(),
                line: z.number().nullable(),
                comments: z.object({ nodes: z.array(z.object({ body: z.string(), authorAssociation: z.string() })) }),
              }),
            ),
          }),
        }),
      }),
    }),
  }),
)

// WARNING: anyone can comment on a public repository, and these comments reach sessions that hold the workflow's tokens.
const TRUSTED_AUTHORS = ['OWNER', 'MEMBER', 'COLLABORATOR']

const SEARCH_LIMIT = '1000'

/** GitHub, with `gh` signed in as the developer or as a GitHub App, on the repository of the working copy's remote. */
export function createGithubForge({ cwd, env }: ForgeContext): Forge {
  const { gh, read, signedInApp } = createGh({ cwd, env })
  const threadsOf = async ({ number, url }: { number: number; url: string }): Promise<ReviewThread[]> => {
    const pages = await read(
      ThreadPages,
      'api',
      'graphql',
      '--paginate',
      '--slurp',
      '-F',
      'owner={owner}',
      '-F',
      'repo={repo}',
      '-F',
      `number=${number}`,
      '-f',
      `query=${THREADS}`,
    )
    return pages
      .flatMap(({ data }) => data.repository.pullRequest.reviewThreads.nodes)
      .filter((thread) => !thread.isResolved)
      .map(({ path, line, comments }) => ({
        pullRequest: url,
        path,
        ...(line !== null && { line }),
        comments: comments.nodes
          .filter(({ authorAssociation }) => TRUSTED_AUTHORS.includes(authorAssociation))
          .map(({ body }) => body),
      }))
      .filter(({ comments }) => comments.length > 0)
  }

  return {
    async findPullRequest(branch) {
      const app = await signedInApp().catch(forgeError('unknown'))
      // Only this user's pull requests of this repository are the ticket's: a fork's or a colleague's is never edited.
      const listed = await gh(
        'pr',
        'list',
        '--head',
        branch,
        '--state',
        'open',
        ...(app === undefined ? ['--author', '@me'] : ['--app', app]),
        '--json',
        'number,url,isCrossRepository,isDraft',
      ).catch(forgeError('unknown'))
      if (listed.code !== 0) {
        throw new ForgeError('unknown', listed.stderr)
      }
      const prs = parseJson(
        z.array(
          z.object({ number: z.number(), url: z.string(), isCrossRepository: z.boolean(), isDraft: z.boolean() }),
        ),
        { text: listed.stdout || '[]', file: 'the answer of gh pr list' },
      )
      const open = prs.find((pr) => !pr.isCrossRepository)
      return open === undefined ? undefined : { id: String(open.number), url: open.url, draft: open.isDraft }
    },

    async createPullRequest({ branch, base, title, body }) {
      const app = await signedInApp().catch(forgeError('refused'))
      const created = await gh(
        'pr',
        'create',
        '--base',
        base,
        '--head',
        branch,
        '--title',
        title,
        '--body',
        body,
        // Warning: GitHub refuses an App as an assignee.
        ...(app === undefined ? ['--assignee', '@me'] : []),
      ).catch(forgeError('refused'))
      const url = created.stdout.trim().split('\n').pop() ?? ''
      if (created.code !== 0 || !url) {
        throw new ForgeError('refused', created.stderr)
      }
      return { id: url, url, draft: false }
    },

    async updatePullRequest(pr, { base, body }) {
      const edited = await gh(
        'pr',
        'edit',
        pr.id,
        ...(base === undefined ? [] : ['--base', base]),
        '--body',
        body,
      ).catch(forgeError('refused'))
      if (edited.code !== 0) {
        throw new ForgeError('refused', edited.stderr)
      }
    },

    async markReady(pr) {
      const marked = await gh('pr', 'ready', pr.id).catch(forgeError('refused'))
      if (marked.code !== 0) {
        throw new ForgeError('refused', marked.stderr)
      }
    },

    async description(pr) {
      const read = await gh('pr', 'view', pr.id, '--json', 'body').catch(forgeError('unknown'))
      if (read.code !== 0) {
        throw new ForgeError('unknown', read.stderr)
      }
      const { body } = parseJson(z.object({ body: z.string() }), {
        text: read.stdout,
        file: 'the answer of gh pr view',
      })
      return body
    },

    async conflicts(pr) {
      const read = await gh('pr', 'view', pr.id, '--json', 'mergeable').catch(forgeError('unknown'))
      if (read.code !== 0) {
        throw new ForgeError('unknown', read.stderr)
      }
      try {
        const { mergeable } = parseJson(z.object({ mergeable: z.string() }), {
          text: read.stdout,
          file: 'the answer of gh pr view',
        })
        return conflictOf(mergeable)
      } catch (error) {
        throw forgeError('unknown')(error)
      }
    },

    async checks(pr) {
      // gh exits non-zero for pending (8) or failing checks too: the rows are read whatever the exit code.
      const read = await gh('pr', 'checks', pr.id, '--json', 'name,state,link')
      if (read.stdout.trim()) {
        const rows = parseJson(
          z.array(z.object({ name: z.string(), state: z.string(), link: z.string().nullable() })),
          { text: read.stdout, file: 'the answer of gh pr checks' },
        )
        return rows.map(
          (row): Check => ({ name: row.name, state: stateOf(row.state), forgeState: row.state, link: row.link ?? '' }),
        )
      }
      if (read.code === 0 || /no checks reported/i.test(read.stderr)) {
        return []
      }
      throw new Error(read.stderr)
    },

    async commitChecks({ sha }) {
      const read = await gh('api', `repos/{owner}/{repo}/commits/${sha}/check-runs?per_page=100`)
      if (read.code !== 0) {
        throw new Error(read.stderr)
      }
      const { check_runs: runs } = parseJson(
        z.object({
          check_runs: z.array(
            z.object({
              name: z.string(),
              status: z.string(),
              conclusion: z.string().nullable(),
              html_url: z.string().nullable(),
            }),
          ),
        }),
        { text: read.stdout, file: 'the answer of gh api check-runs' },
      )
      return runs.map((run): Check => {
        const forgeState = (run.status === 'completed' ? (run.conclusion ?? run.status) : run.status).toUpperCase()
        return { name: run.name, state: stateOf(forgeState), forgeState, link: run.html_url ?? '' }
      })
    },

    async unresolvedThreads({ base, since }) {
      try {
        const merged = await read(
          z.array(z.object({ number: z.number(), url: z.string() })),
          'pr',
          'list',
          '--state',
          'merged',
          '--base',
          base,
          '--search',
          `merged:>=${since.toISOString()}`,
          '--limit',
          SEARCH_LIMIT,
          '--json',
          'number,url',
        )
        const threads: ReviewThread[] = []
        for (const pr of merged) {
          threads.push(...(await threadsOf(pr)))
        }
        return threads
      } catch (error) {
        throw forgeError('unknown')(error)
      }
    },

    async failedLogs(link) {
      const run = /\/actions\/runs\/(\d+)/.exec(link)?.[1]
      if (run === undefined) {
        return link
      }
      const log = await gh('run', 'view', run, '--log-failed')
      if (log.code !== 0) {
        throw new Error(log.stderr)
      }
      return log.stdout
    },
  }
}

function stateOf(state: string): CheckState {
  if (FAILED.includes(state)) {
    return 'failed'
  }
  if (PASSED.includes(state)) {
    return 'passed'
  }
  if (state === 'ACTION_REQUIRED') {
    return 'approval'
  }
  return 'pending'
}

function conflictOf(mergeable: string): boolean | undefined {
  switch (mergeable) {
    case 'CONFLICTING':
      return true
    case 'UNKNOWN':
      return undefined
    default:
      return false
  }
}

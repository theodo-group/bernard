import type { FactoryConfig } from '@bernard/contracts/config'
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
import { exec } from '#cli/processes/process.ts'

type GitlabConfig = Pick<Extract<FactoryConfig['adapters']['forge'], { type: 'gitlab' }>, 'type' | 'host'>

const MergeRequest = z.object({
  iid: z.number(),
  web_url: z.string(),
  project_id: z.number(),
  source_project_id: z.number(),
  draft: z.boolean(),
  /** The merge request's last commit. */
  sha: z.string(),
  head_pipeline: z.object({ id: z.number(), sha: z.string() }).nullish(),
})

const Job = z.object({
  id: z.number(),
  name: z.string(),
  status: z.string(),
  allow_failure: z.boolean(),
  web_url: z.string().nullable(),
})
type Job = z.output<typeof Job>

const Merged = z.object({ iid: z.number(), web_url: z.string(), merged_at: z.string().nullable() })

const Discussion = z.object({
  notes: z.array(
    z.object({
      body: z.string(),
      resolvable: z.boolean(),
      resolved: z.boolean().optional(),
      position: z.object({ new_path: z.string().nullish(), new_line: z.number().nullish() }).nullish(),
    }),
  ),
})
type Discussion = z.output<typeof Discussion>

/**
 * GitLab, with `glab` signed in as the developer (`glab auth login`) on `host`, which it is given as `GITLAB_HOST`.
 * A merge request is the pull request, the jobs of its head pipeline its checks: its trigger jobs too, whose
 * status is their downstream pipeline's. `glab api` resolves `:id` to the project of the working copy's remote.
 */
export function createGitlabForge(config: GitlabConfig, { cwd, env }: ForgeContext): Forge {
  const run = async (...args: string[]): Promise<string> => {
    const result = await exec('glab', { args, cwd, env: { ...env, GITLAB_HOST: config.host } })
    if (result.code !== 0) {
      throw new Error(result.stderr)
    }
    return result.stdout
  }
  const glab = (endpoint: string, ...args: string[]) => run('api', endpoint, ...args)
  const api = async <Schema extends z.ZodType>(
    schema: Schema,
    { endpoint, args = [] }: { endpoint: string; args?: string[] },
  ): Promise<z.output<Schema>> =>
    parseJson(schema, {
      text: (await glab(endpoint, ...args)).trim() || 'null',
      file: `the answer of glab api ${endpoint}`,
    })
  /** The signed-in user. */
  const me = () => api(z.object({ id: z.number() }), { endpoint: 'user' })
  /** Every page of a list, 100 at a time. */
  const all = async <Schema extends z.ZodType>(schema: Schema, endpoint: string): Promise<z.output<Schema>[]> => {
    const separator = endpoint.includes('?') ? '&' : '?'
    const items: z.output<Schema>[] = []
    for (let page = 1; ; page++) {
      const batch = await api(z.array(schema), { endpoint: `${endpoint}${separator}per_page=100&page=${page}` })
      items.push(...batch)
      if (batch.length < 100) {
        return items
      }
    }
  }

  return {
    async findPullRequest(branch) {
      const user = await me().catch(forgeError('unknown'))
      const query = new URLSearchParams({ state: 'opened', source_branch: branch, author_id: String(user.id) })
      const listed = await api(z.array(MergeRequest), { endpoint: `projects/:id/merge_requests?${query}` }).catch(
        forgeError('unknown'),
      )
      // A merge request from a fork targets this project from another one: it is never edited.
      const open = listed.find((mr) => mr.source_project_id === mr.project_id)
      return open === undefined ? undefined : { id: String(open.iid), url: open.web_url, draft: open.draft }
    },

    async createPullRequest({ branch, base, title, body }) {
      const user = await me().catch(forgeError('refused'))
      const fields = [
        ['source_branch', branch],
        ['target_branch', base],
        ['title', title],
        ['description', body],
        ['assignee_id', String(user.id)],
      ].flatMap(([name, value]) => ['-f', `${name}=${value}`])
      const created = await api(MergeRequest.pick({ iid: true, web_url: true, draft: true }).partial().nullable(), {
        endpoint: 'projects/:id/merge_requests',
        args: ['-X', 'POST', ...fields],
      }).catch(forgeError('refused'))
      if (created?.iid === undefined || !created.web_url) {
        throw new ForgeError('refused', 'GitLab answered without a merge request')
      }
      return { id: String(created.iid), url: created.web_url, draft: created.draft === true }
    },

    async updatePullRequest(pr, { base, body }) {
      const fields = [...(base === undefined ? [] : ['-f', `target_branch=${base}`]), '-f', `description=${body}`]
      await glab(`projects/:id/merge_requests/${pr.id}`, '-X', 'PUT', ...fields).catch(forgeError('refused'))
    },

    async markReady(pr) {
      await run('mr', 'update', pr.id, '--ready').catch(forgeError('refused'))
      // Warning: a draft is a prefix of the title, and an older glab exits 0 on one it does not know, such as `[Draft]`.
      const { draft } = await api(MergeRequest, { endpoint: `projects/:id/merge_requests/${pr.id}` }).catch(
        forgeError('refused'),
      )
      if (draft) {
        throw new ForgeError(
          'refused',
          `glab left the draft prefix of the title of ${pr.url}: remove it, or update glab`,
        )
      }
    },

    async description(pr) {
      const mr = await api(z.object({ description: z.string().nullable() }), {
        endpoint: `projects/:id/merge_requests/${pr.id}`,
      }).catch(forgeError('unknown'))
      return mr.description ?? ''
    },

    async conflicts(pr) {
      // The recheck asks GitLab to compute a status it has not computed yet.
      const mr = await api(z.object({ detailed_merge_status: z.string(), has_conflicts: z.boolean() }), {
        endpoint: `projects/:id/merge_requests/${pr.id}?with_merge_status_recheck=true`,
      }).catch(forgeError('unknown'))
      return conflictOf(mr.detailed_merge_status, mr.has_conflicts)
    },

    async checks(pr) {
      const mr = await api(MergeRequest, { endpoint: `projects/:id/merge_requests/${pr.id}` })
      // A head pipeline of an earlier commit is not the checks of this one: none is registered yet.
      if (!mr.head_pipeline || mr.head_pipeline.sha !== mr.sha) {
        return []
      }
      const pipeline = `projects/:id/pipelines/${mr.head_pipeline.id}`
      const jobs = [...(await all(Job, `${pipeline}/jobs`)), ...(await all(Job, `${pipeline}/bridges`))]
      return jobs.map(
        (job): Check => ({ name: job.name, state: stateOf(job), forgeState: job.status, link: job.web_url ?? '' }),
      )
    },

    async commitChecks({ sha }) {
      const [pipeline] = await api(z.array(z.object({ id: z.number() })), {
        endpoint: `projects/:id/pipelines?${new URLSearchParams({ sha, per_page: '1' })}`,
      })
      if (pipeline === undefined) {
        return []
      }
      const path = `projects/:id/pipelines/${pipeline.id}`
      const jobs = [...(await all(Job, `${path}/jobs`)), ...(await all(Job, `${path}/bridges`))]
      return jobs.map(
        (job): Check => ({ name: job.name, state: stateOf(job), forgeState: job.status, link: job.web_url ?? '' }),
      )
    },

    async unresolvedThreads({ base, since }) {
      try {
        // Warning: GitLab filters on the last update only, and a later comment updates a merge request merged long ago.
        const query = new URLSearchParams({ state: 'merged', target_branch: base, updated_after: since.toISOString() })
        const updated = await all(Merged, `projects/:id/merge_requests?${query}`)
        const threads: ReviewThread[] = []
        for (const mr of updated.filter(({ merged_at }) => merged_at !== null && new Date(merged_at) >= since)) {
          const discussions = await all(Discussion, `projects/:id/merge_requests/${mr.iid}/discussions`)
          threads.push(...discussions.filter(isUnresolved).map((discussion) => threadOf(mr.web_url, discussion)))
        }
        return threads
      } catch (error) {
        throw forgeError('unknown')(error)
      }
    },

    async failedLogs(link) {
      const job = /\/-\/jobs\/(\d+)/.exec(link)?.[1]
      if (job === undefined) {
        return link
      }
      return glab(`projects/:id/jobs/${job}/trace`)
    },
  }
}

/**
 * A job allowed to fail passes, as GitLab counts it. A manual job that blocks the pipeline waits for a person; one
 * allowed to fail, the default of a manual job, blocks nothing.
 */
function stateOf(job: Job): CheckState {
  if (job.status === 'success' || job.status === 'skipped') {
    return 'passed'
  }
  if (job.status === 'failed' || job.status === 'canceled') {
    return job.allow_failure ? 'passed' : 'failed'
  }
  if (job.status === 'manual') {
    return job.allow_failure ? 'passed' : 'approval'
  }
  return 'pending'
}

const isUnresolved = ({ notes }: Discussion) => notes.some((note) => note.resolvable && note.resolved !== true)

function threadOf(pullRequest: string, { notes }: Discussion): ReviewThread {
  const position = notes[0]?.position
  return {
    pullRequest,
    ...(position?.new_path && { path: position.new_path }),
    ...(position?.new_line && { line: position.new_line }),
    comments: notes.map(({ body }) => body),
  }
}

function conflictOf(status: string, hasConflicts: boolean): boolean | undefined {
  switch (status) {
    case 'conflict':
      return true
    case 'checking':
    case 'unchecked':
    case 'preparing':
      return undefined
    default:
      return hasConflicts
  }
}

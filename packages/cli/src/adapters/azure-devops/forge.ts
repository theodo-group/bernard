import { parseJson } from '@bernard/contracts/json'
import { z } from 'zod'
import {
  type Check,
  type CheckState,
  type Forge,
  type ForgeContext,
  ForgeError,
  forgeError,
  type PullRequest,
  type ReviewThread,
} from '#cli/forges/forge.ts'
import { exec } from '#cli/processes/process.ts'

/** The policy types whose evaluations are checks: a build, and a status an outside service posts. */
const BUILD = '0609b952-1397-4640-95ec-e00a01b2c241'
const STATUS = 'cbdc66da-9728-4af8-aada-9a5a32e4a226'

const AzurePullRequest = z.object({
  pullRequestId: z.number(),
  isDraft: z.boolean().nullish(),
  repository: z.object({ webUrl: z.string() }),
})
type AzurePullRequest = z.output<typeof AzurePullRequest>

const CompletedPullRequest = AzurePullRequest.extend({
  closedDate: z.string(),
  repository: AzurePullRequest.shape.repository.extend({ id: z.string(), project: z.object({ id: z.string() }) }),
})
type CompletedPullRequest = z.output<typeof CompletedPullRequest>

const Thread = z.object({
  status: z.string().nullish(),
  isDeleted: z.boolean().nullish(),
  threadContext: z
    .object({ filePath: z.string().nullish(), rightFileStart: z.object({ line: z.number() }).nullish() })
    .nullish(),
  comments: z.array(z.object({ content: z.string().nullish(), commentType: z.string().nullish() })),
})

const OPEN_THREAD = ['active', 'pending']

const PAGE = 100

const Evaluation = z.object({
  status: z.string(),
  configuration: z.object({
    type: z.object({ id: z.string(), displayName: z.string() }),
    settings: z.object({ displayName: z.string().optional() }).optional(),
  }),
  context: z.object({ buildId: z.number().optional() }).nullish(),
})

/**
 * Azure DevOps Repos, with `az` and its `azure-devops` extension signed in, which finds the organization, the project
 * and the repository from the working copy's remote. The build and status policies are the checks; the others, such
 * as a minimum number of reviewers, are the team's review. It cannot serve a log: `failedLogs` gives the build's link.
 */
export function createAzureDevopsForge({ cwd, env }: ForgeContext): Forge {
  const az = async <Schema extends z.ZodType>(schema: Schema, ...args: string[]): Promise<z.output<Schema>> => {
    const result = await exec('az', { args: [...args, '-o', 'json'], cwd, env })
    if (result.code !== 0) {
      throw new Error(result.stderr)
    }
    return parseJson(schema, {
      text: result.stdout.trim() || 'null',
      file: `the answer of az ${args.slice(0, 3).join(' ')}`,
    })
  }
  const completed = async (base: string): Promise<CompletedPullRequest[]> => {
    const prs: CompletedPullRequest[] = []
    for (;;) {
      const page = await az(
        z.array(CompletedPullRequest),
        'repos',
        'pr',
        'list',
        '--status',
        'completed',
        '--target-branch',
        base,
        '--top',
        String(PAGE),
        '--skip',
        String(prs.length),
      )
      prs.push(...page)
      if (page.length < PAGE) {
        return prs
      }
    }
  }
  const threadsOf = async (pr: CompletedPullRequest): Promise<ReviewThread[]> => {
    const { value } = await az(
      z.object({ value: z.array(Thread) }),
      'devops',
      'invoke',
      '--area',
      'git',
      '--resource',
      'pullRequestThreads',
      '--route-parameters',
      `project=${pr.repository.project.id}`,
      `repositoryId=${pr.repository.id}`,
      `pullRequestId=${pr.pullRequestId}`,
      '--api-version',
      '7.1',
    )
    return value
      .filter((thread) => thread.isDeleted !== true && OPEN_THREAD.includes(thread.status ?? ''))
      .map(({ threadContext, comments }) => ({
        pullRequest: urlOf(pr),
        ...(threadContext?.filePath && { path: threadContext.filePath.replace(/^\//, '') }),
        ...(threadContext?.rightFileStart && { line: threadContext.rightFileStart.line }),
        comments: comments.flatMap(({ content, commentType }) =>
          commentType === 'system' || !content ? [] : [content],
        ),
      }))
      .filter(({ comments }) => comments.length > 0)
  }
  const urlOf = (pr: AzurePullRequest) => `${pr.repository.webUrl}/pullrequest/${pr.pullRequestId}`
  const pullRequestOf = (pr: AzurePullRequest): PullRequest => ({
    id: String(pr.pullRequestId),
    url: urlOf(pr),
    draft: pr.isDraft === true,
  })

  return {
    async findPullRequest(branch) {
      // Only this user's pull requests are the ticket's: a colleague's is never edited.
      const me = await az(z.string(), 'account', 'show', '--query', 'user.name').catch(forgeError('unknown'))
      const listed = await az(
        z.array(AzurePullRequest),
        'repos',
        'pr',
        'list',
        '--source-branch',
        branch,
        '--status',
        'active',
        '--creator',
        me,
      ).catch(forgeError('unknown'))
      const open = listed[0]
      return open === undefined ? undefined : pullRequestOf(open)
    },

    async createPullRequest({ branch, base, title, body }) {
      const created = await az(
        AzurePullRequest.nullable(),
        'repos',
        'pr',
        'create',
        '--source-branch',
        branch,
        '--target-branch',
        base,
        '--title',
        title,
        '--description',
        body,
      ).catch(forgeError('refused'))
      if (!created) {
        throw new ForgeError('refused', 'Azure DevOps answered without a pull request')
      }
      return pullRequestOf(created)
    },

    async updatePullRequest(pr, { base, body }) {
      const target = base === undefined ? [] : ['--target-branch', base]
      await az(z.unknown(), 'repos', 'pr', 'update', '--id', pr.id, ...target, '--description', body).catch(
        forgeError('refused'),
      )
    },

    async markReady(pr) {
      await az(z.unknown(), 'repos', 'pr', 'update', '--id', pr.id, '--draft', 'false').catch(forgeError('refused'))
    },

    async description(pr) {
      const shown = await az(
        z.object({ description: z.string().nullish() }),
        'repos',
        'pr',
        'show',
        '--id',
        pr.id,
      ).catch(forgeError('unknown'))
      return shown.description ?? ''
    },

    async conflicts(pr) {
      const status = await az(
        z.string().nullable(),
        'repos',
        'pr',
        'show',
        '--id',
        pr.id,
        '--query',
        'mergeStatus',
      ).catch(forgeError('unknown'))
      return status === null ? undefined : conflictOf(status)
    },

    async checks(pr) {
      const evaluations = await az(z.array(Evaluation), 'repos', 'pr', 'policy', 'list', '--id', pr.id)
      // The builds are under the project: the repository's web URL is `<project>/_git/<repository>`.
      const project = pr.url.replace(/\/_git\/.*$/, '')
      return evaluations
        .filter((evaluation) => [BUILD, STATUS].includes(evaluation.configuration.type.id))
        .map(
          (evaluation): Check => ({
            name: evaluation.configuration.settings?.displayName || evaluation.configuration.type.displayName,
            state: stateOf(evaluation.status),
            forgeState: evaluation.status,
            link:
              evaluation.context?.buildId === undefined
                ? ''
                : `${project}/_build/results?buildId=${evaluation.context.buildId}`,
          }),
        )
    },

    async commitChecks({ branch, sha }) {
      const runs = await az(
        z.array(
          z.object({
            name: z.string(),
            status: z.string(),
            result: z.string().nullish(),
            link: z.string().nullish(),
          }),
        ),
        'pipelines',
        'runs',
        'list',
        '--branch',
        branch,
        '--query-order',
        'QueueTimeDesc',
        '--query',
        `[?sourceVersion=='${sha}'].{name: definition.name, status: status, result: result, link: _links.web.href}`,
      )
      // The newest run of each pipeline is the one that counts.
      const latest = new Map(runs.toReversed().map((run) => [run.name, run] as const))
      return [...latest.values()].map((run): Check => {
        const concluded = run.status === 'completed'
        return {
          name: run.name,
          state: !concluded ? 'pending' : stateOfRun(run.result),
          forgeState: concluded ? (run.result ?? run.status) : run.status,
          link: run.link ?? '',
        }
      })
    },

    async unresolvedThreads({ base, since }) {
      try {
        const threads: ReviewThread[] = []
        for (const pr of (await completed(base)).filter(({ closedDate }) => new Date(closedDate) >= since)) {
          threads.push(...(await threadsOf(pr)))
        }
        return threads
      } catch (error) {
        throw forgeError('unknown')(error)
      }
    },

    async failedLogs(link) {
      return link
    },
  }
}

function stateOf(status: string): CheckState {
  if (status === 'approved' || status === 'notApplicable') {
    return 'passed'
  }
  if (status === 'rejected' || status === 'broken') {
    return 'failed'
  }
  return 'pending'
}

function stateOfRun(result: string | null | undefined): CheckState {
  return result === 'succeeded' ? 'passed' : 'failed'
}

function conflictOf(mergeStatus: string): boolean | undefined {
  switch (mergeStatus) {
    case 'conflicts':
      return true
    case 'queued':
    case 'notSet':
      return undefined
    default:
      return false
  }
}

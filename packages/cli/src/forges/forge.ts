import type { FactoryConfig } from '@bernard/contracts/config'
import type { BranchName } from '@bernard/contracts/ids'
import { messageOf } from '#cli/errors.ts'

type ForgeConfig = FactoryConfig['adapters']['forge']

/** Where a check stands, whatever the forge calls it. */
export type CheckState = 'passed' | 'failed' | 'pending' | 'approval'

/** One check of a pull request's last commit: a GitHub check, a GitLab job, an Azure DevOps build policy. */
export interface Check {
  name: string
  state: CheckState
  /** The forge's own word for the state, such as `TIMED_OUT` or `broken`: what the session reads of a failure. */
  forgeState: string
  /** The check's page on the forge, empty when it has none. */
  link: string
}

/** A pull request, as the forge names it: a GitLab merge request is one. */
export interface PullRequest {
  url: string
  id: string
  draft: boolean
}

export interface ReviewThread {
  pullRequest: string
  path?: string
  line?: number
  comments: string[]
}

/**
 * What the command does after a forge's refusal: `unknown` when the forge could not read a pull request, so that it
 * never opens a second one or edits blind, `refused` when it would not open or update one.
 */
type ForgeErrorKind = 'unknown' | 'refused'

export class ForgeError extends Error {
  override name = 'ForgeError'
  readonly kind: ForgeErrorKind
  constructor(kind: ForgeErrorKind, message: string) {
    super(message)
    this.kind = kind
  }
}

/** Rethrows a failed call of the forge's tool as a `ForgeError` of that kind: `call.catch(forgeError('refused'))`. */
export const forgeError =
  (kind: ForgeErrorKind) =>
  (error: unknown): never => {
    throw new ForgeError(kind, messageOf(error))
  }

/** The forge a project opens its pull requests on, and reads their checks from (IDR ports-and-adapters). */
export interface Forge {
  /** This user's open pull request from the branch, in this repository, if any. Throws a `ForgeError` `unknown`. */
  findPullRequest: (branch: BranchName) => Promise<PullRequest | undefined>
  /**
   * Opens a pull request from the branch, assigned to this user unless the forge cannot assign it to a bot. Throws a
   * `ForgeError` `refused`.
   */
  createPullRequest: (request: {
    branch: BranchName
    base: BranchName
    title: string
    body: string
  }) => Promise<PullRequest>
  /** Replaces the description, and the base when given: never the title. Throws a `ForgeError` `refused`. */
  updatePullRequest: (pullRequest: PullRequest, update: { base?: BranchName; body: string }) => Promise<void>
  markReady: (pullRequest: PullRequest) => Promise<void>
  /** The description, as the forge stores it. Throws a `ForgeError` `unknown`. */
  description: (pullRequest: PullRequest) => Promise<string>
  /**
   * Whether the pull request conflicts with its base: `undefined` while the forge has not computed it. Any other reason
   * it cannot merge is `false`. Throws a `ForgeError` `unknown`.
   */
  conflicts: (pullRequest: PullRequest) => Promise<boolean | undefined>
  /** The checks of the pull request's last commit: none when none is registered yet. Throws when it cannot read them. */
  checks: (pullRequest: PullRequest) => Promise<Check[]>
  /**
   * The checks of a commit pushed to a branch that has no pull request, which is what a project's CI runs on a push:
   * none when none is registered yet. Throws when it cannot read them.
   */
  commitChecks: (commit: { branch: BranchName; sha: string }) => Promise<Check[]>
  unresolvedThreads: (merged: { base: BranchName; since: Date }) => Promise<ReviewThread[]>
  /** The failed job's log, from the link of its check, or the link itself when the forge cannot serve it. */
  failedLogs: (link: string) => Promise<string>
}

/** What an adapter runs its tool with: the project's folder, whose git remote names the repository, and the environment. */
export interface ForgeContext {
  cwd: string
  env: Record<string, string | undefined>
}

/** Builds the forge adapter the project's config names: the entry point wires it, so the port imports no adapter. */
export type CreateForge = (config: ForgeConfig, context: ForgeContext) => Forge

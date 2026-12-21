import { execFileSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/branch-naming'
import { BranchName, type FeatureName, HandoffName, SkillName, StepId, type TicketId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline'
import type { HarnessDriver } from '@bernard/orchestrator/ports'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import type { StepOutcome } from '@bernard/orchestrator/step/step'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch } from '@bernard/testing/step'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { gitDir } from './git.ts'
import { SUPERVISORS } from './supervisors.ts'
import { tmuxDir } from './tmux.ts'

const RUN_IDENTITY = aRunIdentity()

/**
 * A `coder` that runs each workspace as a local clone of `FAKE_REMOTE`, checked out the way
 * core/coder/template/main.tf does: on its branch when the remote has it, else on a new one from its base.
 */
const FAKE_CODER = `#!/usr/bin/env bash
set -eu
root="$FAKE_CODER_ROOT"
cmd=$1; shift
case $cmd in
  list)
    printf '['; sep=''
    for d in "$root"/ws/*/; do
      [ -d "$d" ] || continue
      status=running; [ -e "$root/stopped.$(basename "$d")" ] && status=stopped
      printf '%s{"name":"%s","latest_build":{"status":"%s","resources":[{"agents":[{"status":"connected","lifecycle_state":"ready"}]}]}}' "$sep" "$(basename "$d")" "$status"; sep=','
    done
    printf ']\\n' ;;
  create)
    name=$1; shift; branch=; base=
    while [ $# -gt 0 ]; do
      case $1 in
        --parameter) case $2 in branch=*) branch=\${2#branch=};; base=*) base=\${2#base=};; esac; shift 2;;
        *) shift;;
      esac
    done
    home="$root/ws/$name"; work="$home/work"
    trap 'rm -rf "$home"' ERR
    mkdir -p "$home"
    git clone --quiet "$FAKE_REMOTE" "$work"
    cd "$work"
    if git rev-parse --verify --quiet "origin/$branch" >/dev/null; then
      git checkout --quiet "$branch"
    else
      git checkout --quiet --no-track -b "$branch" "origin/$base"
    fi ;;
  start) echo "$1" >> "$root/started"; rm -f "$root/stopped.$1" ;;
  stop) echo "$1" >> "$root/stops"; touch "$root/stopped.$1" ;;
  delete) rm -rf "$root/ws/$1" ;;
  ssh) tee -a "$root/scripts.$1" | HOME="$root/ws/$1" bash -s ;;
esac
`

const driver: HarnessDriver = {
  model: () => undefined,
  effort: () => undefined,
  command: () => ['true'],
  environment: () => ({}),
  answer: () => ({ outcome: { result: 'passed', openQuestions: [] }, handoff: {} }),
  readable: () => ({}),
}

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}
export const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', args, { cwd, encoding: 'utf8', env: { PATH: `${gitDir}:/usr/bin:/bin`, ...IDENTITY } }).trim()
export const result = (step: string, outcome: Partial<StepOutcome>): RecordLine => ({
  kind: 'result',
  step: StepId.parse(step),
  attempt: 1,
  outcome: { result: 'passed', openQuestions: [], ...outcome },
})
export const START: RecordLine = { kind: 'start', name: 'default', pipeline: PipelineSchema.parse({}) }

/** Makes the ticket's workspace on its branch from `main`, as its first step does: a record needs one. */
export const began = (coder: Runner, { feature, ticket }: { feature: FeatureName; ticket: TicketId }) =>
  coder.run({
    feature,
    ticket,
    step: id.defaultStep('implement'),
    skill: SkillName.parse('implement'),
    handoff: HandoffName.parse('implement'),
    maxSilence: 60_000,
    attempt: 1,
    branch: BranchName.parse(`ticket/${feature}-${ticket}`),
    baseBranch: id.MAIN_BRANCH,
  })

/** A project's checkout, the remote the fake `coder` clones each workspace from, and the runners on them. */
export function fake() {
  const root = seeded('bernard-coder-')
  const remote = join(root, 'remote.git')
  // The project's checkout, from which the runner asks the remote whether a branch is there.
  git(root, 'init', '-q', '-b', 'main')
  git(root, 'remote', 'add', 'origin', remote)
  git(root, 'config', 'user.name', 'Test')
  git(root, 'config', 'user.email', 'test@example.com')
  const env = {
    PATH: `${join(root, 'bin')}:${tmuxDir}:${gitDir}:/usr/bin:/bin`,
    FAKE_CODER_ROOT: root,
    FAKE_REMOTE: remote,
    ...IDENTITY,
  }
  const runner = () =>
    createCoderRunner(
      { template: 'any', repo: 'any', supervisor: 'none' },
      {
        context: {
          naming: DEFAULT_BRANCH_NAMING,
          driver,
          launchOf: () => aLaunch(),
          telemetry: jsonlTelemetry(join(root, 'runs')).start(RUN_IDENTITY),
          features: 'docs/features',
          root,
          scratch: 'tmp/factory',
          env,
          secrets: createSecrets([]),
          pollMs: 50,
          onEvent: () => {},
          onFatal: () => {},
        },
        setup: { yes: true, env: {}, say: () => {} },
        supervisors: SUPERVISORS,
      },
    )
  return {
    root,
    remote,
    runner,
    remoteBranches: () => git(remote, 'for-each-ref', '--format=%(refname:short)', 'refs/heads/').split('\n'),
    workOf: (workspace: string) => join(root, 'ws', workspace, 'work'),
  }
}

function seeded(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix))
  mkdirSync(join(dir, 'bin'))
  writeFileSync(join(dir, 'bin', 'coder'), FAKE_CODER)
  chmodSync(join(dir, 'bin', 'coder'), 0o755)
  const origin = join(dir, 'remote.git')
  execFileSync('git', ['init', '-q', '--bare', '-b', 'main', origin])
  const seed = join(dir, 'seed')
  execFileSync('git', ['init', '-q', '-b', 'main', seed])
  writeFileSync(join(seed, 'README.md'), 'project\n')
  git(seed, 'add', '-A')
  git(seed, 'commit', '-qm', 'project')
  git(seed, 'push', '-q', origin, 'main')
  return dir
}

import { chmodSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { TicketActorId } from '@bernard/contracts/actor-id'
import { DEFAULT_BRANCH_NAMING } from '@bernard/contracts/config/branch-naming'
import { BranchName, HandoffName, StepId } from '@bernard/contracts/ids'
import { PipelineSchema } from '@bernard/contracts/pipeline/pipeline'
import { AttemptRef } from '@bernard/contracts/step/attempt-ref'
import type { RecordLine } from '@bernard/orchestrator/record/layout'
import type { StepOutcome } from '@bernard/orchestrator/step/step'
import { jsonlTelemetry } from '@bernard/telemetry/jsonl'
import { id } from '@bernard/testing/ids'
import { aRunIdentity } from '@bernard/testing/run-identity'
import { aLaunch } from '@bernard/testing/step'
import { tempFolder } from '@bernard/testing/temp-folder'
import { createCoderRunner } from '#cli/adapters/coder/runner.ts'
import type { Runner } from '#cli/runners/runner.ts'
import { createSecrets } from '#cli/secrets.ts'
import { git } from '#cli-test/helpers/machine/git.ts'
import { SUPERVISORS } from '#cli-test/helpers/machine/supervisors.ts'
import { testEnv } from '#cli-test/helpers/machine/test-env.ts'
import { initRepo, pushToNewRemote } from '#cli-test/helpers/projects/git-project.ts'
import { driver, outcome as passed } from './driver.ts'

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
    git config user.name Test; git config user.email test@example.com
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

const IDENTITY = {
  GIT_AUTHOR_NAME: 'Test',
  GIT_AUTHOR_EMAIL: 'test@example.com',
  GIT_COMMITTER_NAME: 'Test',
  GIT_COMMITTER_EMAIL: 'test@example.com',
}
export const result = (step: string, outcome: Partial<StepOutcome>): RecordLine => ({
  kind: 'result',
  step: StepId.parse(step),
  attempt: 1,
  outcome: { ...passed, ...outcome },
})
export const START: RecordLine = { kind: 'start', name: 'default', pipeline: PipelineSchema.parse({}) }

/** Makes the ticket's workspace on its branch from `main`, as its first step does: a record needs one. */
export const began = (coder: Runner, actorId: TicketActorId) =>
  coder.run({
    ref: new AttemptRef(actorId, { step: id.defaultStep('implement'), attempt: 1 }),
    prompt: { params: {} },
    subagents: [],
    handoff: HandoffName.parse('implement'),
    maxSilence: 3_600_000,
    branch: BranchName.parse(`ticket/${actorId.feature}-${actorId.ticket}`),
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
    ...testEnv({ fakes: [join(root, 'bin')] }),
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
          driver: { ...driver, command: () => ['true'] },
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
  const dir = tempFolder(prefix)
  mkdirSync(join(dir, 'bin'))
  writeFileSync(join(dir, 'bin', 'coder'), FAKE_CODER)
  chmodSync(join(dir, 'bin', 'coder'), 0o755)
  const seed = join(dir, 'seed')
  initRepo(seed, { 'README.md': 'project\n' })
  pushToNewRemote(seed, join(dir, 'remote.git'))
  return dir
}

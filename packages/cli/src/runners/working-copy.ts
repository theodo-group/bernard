import { StepNotFoundError, type WorkingCopy } from '@bernard/orchestrator/ports'
import type { GitWork } from './git/git.ts'
import { workingCopyOf } from './git/working-copy-ref.ts'
import { refuseLeak } from './leaks.ts'
import { quote } from './shell.ts'
import { stoppedOnFailure } from './step-run.ts'
import { stepFolder } from './supervised-attempt.ts'

// A checkpoint commits the whole working tree, untracked files included, so a step is judged on what it
// changed itself, not on the uncommitted work of the steps before it.
const DIFF_MARKER = '@@@@ path'

const DIFF =
  'git --literal-pathspecs diff --no-renames --no-color --no-ext-diff --no-textconv --src-prefix=a/ --dst-prefix=b/'

// WARNING: the index starts from HEAD, not empty: `add -A` would leave out a tracked file that matches an ignore rule.
const WORKING_TREE =
  'export GIT_INDEX_FILE="$(mktemp -u)"; git read-tree HEAD; git add -A; git write-tree; rm -f "$GIT_INDEX_FILE"'

export function gitWorkingCopy(work: GitWork): WorkingCopy {
  const { context, turns } = work
  const { scratch, secrets, onFatal } = context
  const { git, gitWithin, placeFor } = turns
  return {
    // Warning: the checkpoint is kept in the step folder too, for a resumed run that rejoins the step to check its write scope.
    // WARNING: the checkpoint stays unsigned: it is never pushed, and signing it would call the agent at every step.
    checkpoint: async (request, options) => {
      const file = quote(`${stepFolder(scratch, request.ref)}/checkpoint`)
      if (options?.rejoin === true) {
        return stoppedOnFailure(work, {
          request,
          work: async () => {
            await placeFor(workingCopyOf(request), 'rejoin')
            const saved = (
              await git(workingCopyOf(request), { kind: 'checkpoint', script: `cat -- ${file} 2>/dev/null || true` })
            ).trim()
            if (saved === '') {
              throw new StepNotFoundError(`${request.ref.label} left no checkpoint`)
            }
            return saved
          },
        })
      }
      await placeFor(workingCopyOf(request), 'step')
      if (options?.given !== undefined) {
        await git(workingCopyOf(request), {
          kind: 'other',
          script: `mkdir -p ${quote(stepFolder(scratch, request.ref))}\necho ${quote(options.given)} > ${file}`,
        })
        return options.given
      }
      return (
        await git(workingCopyOf(request), {
          kind: 'checkpoint',
          script: [
            `tree=$(${WORKING_TREE})`,
            'commit=$(git commit-tree "$tree" -p HEAD -m "factory checkpoint")',
            `mkdir -p ${quote(stepFolder(scratch, request.ref))}`,
            `echo "$commit" > ${file}`,
            'echo "$commit"',
          ].join('\n'),
        })
      ).trim()
    },
    holdsCheckpoint: async (request, checkpoint) => {
      const script = [
        'code=0',
        `git cat-file -e ${quote(checkpoint)} || code=$?`,
        'if [ "$code" -eq 0 ]; then',
        `  git cat-file -e ${quote(`${checkpoint}^{commit}`)} || code=$?`,
        'fi',
        'if [ "$code" -gt 1 ]; then exit "$code"; fi',
        'echo "$code"',
      ].join('\n')
      return (await git(workingCopyOf(request), { kind: 'scope-check', script: script })).trim() === '0'
    },
    changedSince: async (request, { checkpoint, timeout }) =>
      (
        await gitWithin(workingCopyOf(request), {
          kind: 'scope-check',
          script: `tree=$(${WORKING_TREE})\ngit diff --no-renames --name-only -z ${quote(checkpoint)} "$tree"`,
          timeout,
        })
      )
        .split('\0')
        .filter(Boolean),
    restore: async (request, { checkpoint, paths, timeout }) => {
      const restoreOne = (path: string) =>
        `if git cat-file -e ${quote(`${checkpoint}:${path}`)} 2>/dev/null; then git --literal-pathspecs checkout ${quote(checkpoint)} -- ${quote(path)} && git --literal-pathspecs reset -q -- ${quote(path)}; else rm -f -- ${quote(path)}; fi`
      await gitWithin(workingCopyOf(request), { kind: 'restore', script: paths.map(restoreOne).join('\n'), timeout })
    },
    saveOutside: async (request, { checkpoint, paths }) => {
      const { handoffDir } = request
      if (handoffDir === undefined) {
        return paths
      }
      const scan = await git(workingCopyOf(request), {
        kind: 'restore',
        script: `tree=$(${WORKING_TREE})\nprintf '%s\\n' "$tree"\n${paths
          .map((path) => `printf '${DIFF_MARKER}\\n'\n${DIFF} ${quote(checkpoint)} "$tree" -- ${quote(path)}`)
          .join('\n')}`,
      })
      const [tree = '', ...diffs] = scan.split(`\n${DIFF_MARKER}`)
      const kept = paths.filter((path, index) => {
        const diff = diffs[index] ?? ''
        const [nameRule] = secrets.scan(path)
        if (nameRule !== undefined) {
          refuseLeak(onFatal, { file: '[file name]', rule: nameRule })
        }
        const [rule] = secrets.scan(diff)
        if (rule !== undefined) {
          refuseLeak(onFatal, { file: path, rule })
        }
        return !diff.split('\n').some((line) => line.startsWith('Binary files '))
      })
      const file = quote(`${handoffDir}/out-of-scope`)
      const diff =
        kept.length > 0 ? `${DIFF} ${quote(checkpoint)} ${quote(tree.trim())} -- ${kept.map(quote).join(' ')}` : ':'
      await git(workingCopyOf(request), {
        kind: 'restore',
        script: `mkdir -p ${quote(handoffDir)}\nn=1\nname=${file}.patch\nwhile [ -e "$name" ]; do n=$((n+1)); name=${file}-$n.patch; done\n${diff} > "$name"`,
      })
      return paths.filter((path) => !kept.includes(path))
    },
    applyPatch: async (request, { paths, check }) => {
      const { handoffDir } = request
      if (handoffDir === undefined) {
        return
      }
      const include = paths.map((path) => `--include=${quote(path.replace(/[*?[\\]/g, '\\$&'))}`).join(' ')
      const apply = `git apply --binary ${include}`
      await git(workingCopyOf(request), {
        kind: 'other',
        script: `base=${quote(`${handoffDir}/out-of-scope`)}\nn=1\nfile="$base.patch"\nwhile [ -e "$base-$((n+1)).patch" ]; do n=$((n+1)); file="$base-$n.patch"; done\n[ -e "$file" ] || { echo "no patch at $file" >&2; exit 1; }\n[ -s "$file" ] || exit 0\nif ${apply} --check --reverse "$file" 2>/dev/null; then exit 0; fi\n${apply} ${check ? '--check ' : ''}"$file"`,
      })
    },
  }
}

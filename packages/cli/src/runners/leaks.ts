import { SecretLeakError } from '#cli/secrets.ts'
import type { RunnerContext } from './runner.ts'
import { quote } from './shell.ts'

// A leak stops the run: a warning would let it go on, and leak again at the next line.
export const refuseLeak = (
  onFatal: RunnerContext['onFatal'],
  { file, rule }: { file: string; rule: string },
): never => {
  const error = new SecretLeakError(file, rule)
  onFatal(error)
  throw error
}

/** What an unborn branch holds: `stageAndShow` prints it as the head of a branch with no commit yet. */
const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'

/** The marker line that opens a staged file in the output of `stageAndShow`: its hex-encoded path follows it. No added line starts with it. */
const FILE_MARKER = '@@file '

/**
 * A script that stages the path over HEAD, refusing a record log that would lose a line, in an index of its own so that what a session staged elsewhere stays
 * out, then prints HEAD (the empty tree for an unborn branch), the tree of that index and, for each file it changes, a marker line with its path
 * hex-encoded, so that a newline in it hides nothing, then its added lines, each with its leading `+`. The diff is
 * read as text whatever the file holds (a NUL byte, a `-diff` attribute), and only after its first hunk header, so
 * that a content line never passes for a file header.
 */
export const stageAndShow = (path: string, log?: string) =>
  [
    'export GIT_INDEX_FILE="$(mktemp -u)"',
    'tmp=$(mktemp)',
    'added=$(mktemp)',
    `trap 'rm -f "$GIT_INDEX_FILE" "$tmp" "$added"' EXIT`,
    `head=$(git rev-parse -q --verify HEAD || printf '%s' ${EMPTY_TREE})`,
    'printf "%s\\n" "$head"',
    'git read-tree "$head"',
    `git add -- ${quote(path)}`,
    ...(log === undefined
      ? []
      : [
          `lost=$(git diff --cached --numstat --no-renames -- ${quote(log)} | cut -f2)`,
          'if [ -n "$lost" ] && [ "$lost" != 0 ]; then',
          `  { printf '%s' ${quote(`the record ${log} would lose lines: `)}; git diff --cached --no-color --no-renames -U0 --text --no-textconv --no-ext-diff -- ${quote(log)} | sed -n '/^@@ /,$p' | grep -a '^-' || true; } >&2`,
          `  git checkout HEAD -- ${quote(log)}`,
          '  exit 1',
          'fi',
        ]),
    'git write-tree',
    // A failing diff stops the script: only grep's no match is tolerated, so a file never passes unscanned.
    `git diff --cached --no-color --no-renames --name-only -z -- ${quote(path)} | while IFS= read -r -d '' file; do`,
    `  printf '\\n${FILE_MARKER}%s\\n' "$(printf '%s' "$file" | od -An -v -tx1 | tr -d ' \\n')"`,
    `  git --literal-pathspecs diff --cached --no-color --no-renames -U0 --text --no-textconv --no-ext-diff -- "$file" > "$tmp" || exit 1`,
    `  sed -n '/^@@ /,$p' "$tmp" > "$added" || exit 1`,
    `  grep -a '^+' "$added" || [ $? -eq 1 ] || exit 1`,
    'done',
  ].join('\n')

/** The first staged file whose name or added lines match a secret rule, with the rule. */
export function findLeak(staged: string, scan: (text: string) => string[]): { file: string; rule: string } | undefined {
  for (const chunk of staged.split(`\n${FILE_MARKER}`).slice(1)) {
    const newline = chunk.indexOf('\n')
    const lines = chunk
      .slice(newline + 1)
      .split('\n')
      .filter((text) => text.startsWith('+'))
      .map((text) => text.slice(1))
    const file = Buffer.from(chunk.slice(0, newline), 'hex').toString()
    // A file name that holds a secret is not named in the error either.
    const [nameRule] = scan(file)
    if (nameRule !== undefined) {
      return { file: '[file name]', rule: nameRule }
    }
    const [rule] = scan(lines.join('\n'))
    if (rule !== undefined) {
      return { file, rule }
    }
  }
  return undefined
}

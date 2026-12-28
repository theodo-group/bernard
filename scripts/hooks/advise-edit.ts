// Tells Claude Code what is worth a second look in the edit it just made. It blocks nothing: the session decides.
// Usage: the `PostToolUse` hook of .claude/settings.json, with the edit on stdin.
import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { z } from 'zod'
import { avoidedWords } from './glossary.ts'

const IGNORES_WITHOUT_ADVICE = ['useMaxParams', 'noProcessEnv', 'noExplicitAny']
const COMMENT = /^\s*(?:\/\/|\/\*|\*(?!\/)|#(?!!))\s*\S/
const CODE = /\.(?:[cm]?[jt]sx?|css|sh|ya?ml)$/

const Edit = z.object({ old_string: z.string(), new_string: z.string() })
const Payload = z.object({
  tool_input: z.object({
    file_path: z.string(),
    content: z.string().optional(),
    edits: z.array(Edit).optional(),
    ...Edit.partial().shape,
  }),
  tool_response: z.object({ originalFile: z.string().nullish() }).optional().catch(undefined),
})

type Change = { file: string; removed: string[]; added: string[] }

function changeOf({ tool_input: input, tool_response: response }: z.infer<typeof Payload>): Change {
  const edits = input.edits ?? [
    {
      old_string: input.old_string ?? response?.originalFile ?? '',
      new_string: input.new_string ?? input.content ?? '',
    },
  ]
  const before = edits.flatMap((edit) => edit.old_string.split('\n'))
  const after = edits.flatMap((edit) => edit.new_string.split('\n'))
  const missing = (lines: string[], from: string[]) => {
    const known = new Set(from.map((line) => line.trim()))
    return lines.filter((line) => !known.has(line.trim()))
  }
  return { file: input.file_path, removed: missing(before, after), added: missing(after, before) }
}

function removedComments({ file, removed }: Change): string[] {
  const comments = CODE.test(file) ? removed.filter((line) => COMMENT.test(line) && !line.includes('biome-ignore')) : []
  return comments.length === 0
    ? []
    : [
        `This edit removed or reworded these comments. Restore them, unless what they describe is gone:\n${comments.map((line) => `  ${line.trim()}`).join('\n')}`,
      ]
}

function newIgnores({ added }: Change): string[] {
  const rules = added.flatMap((line) => /biome-ignore(?:-\w+)? \w+\/\w+\/(\w+)/.exec(line)?.[1] ?? [])
  return [...new Set(rules)]
    .filter((rule) => !IGNORES_WITHOUT_ADVICE.includes(rule))
    .map(
      (rule) =>
        `This edit ignores \`${rule}\`, which this repo rarely does. Prefer code that needs no ignore. Keep it only when the rule cannot hold there, and say so to the user.`,
    )
}

const prose = (text: string) => text.replaceAll(/`[^`]*`|\]\([^)]*\)|https?:\S+/g, ' ')
const wordsOf = (name: string) => name.replaceAll(/([a-z\d])([A-Z])/g, '$1 $2')

function vocabularyOf({ file, added }: Change): string {
  if (file.endsWith('.md')) {
    return prose(added.join('\n'))
  }
  if (!/\.tsx?$/.test(file)) {
    return ''
  }
  const names = added.flatMap(
    (line) => /^export (?:async )?(?:const|function|class|interface|type) (\w+)/.exec(line)?.[1] ?? [],
  )
  return [...added.filter((line) => COMMENT.test(line)).map(prose), ...names.map(wordsOf)].join('\n')
}

function avoided(change: Change, root: string): string[] {
  const text = vocabularyOf(change)
  const isGlossary = /(?:CONTEXT\.md|\/docs\/glossary\/.*)$/.test(change.file)
  const hits = isGlossary
    ? []
    : avoidedWords(root).filter(({ word }) =>
        new RegExp(`(?<![\\w-])${word.replaceAll(/[^\w\s]/g, '\\$&')}s?(?![\\w-])`, 'i').test(text),
      )
  return hits.length === 0
    ? []
    : [
        `The glossary avoids these words for a term of its own. Use the term when you mean it, and keep the word in its everyday sense:\n${hits.map(({ word, instead }) => `  "${word}": ${instead.join(', ')}`).join('\n')}`,
      ]
}

function rootOf(file: string): string | undefined {
  const { status, stdout } = spawnSync('git', ['-C', dirname(file), 'rev-parse', '--show-toplevel'], {
    encoding: 'utf8',
  })
  const root = stdout.trim()
  return status === 0 && existsSync(join(root, 'docs/glossary')) ? root : undefined
}

const change = changeOf(Payload.parse(JSON.parse(readFileSync(0, 'utf8'))))
const root = rootOf(change.file)
const advice = root === undefined ? [] : [...removedComments(change), ...newIgnores(change), ...avoided(change, root)]
if (advice.length > 0) {
  process.stdout.write(
    JSON.stringify({ hookSpecificOutput: { hookEventName: 'PostToolUse', additionalContext: advice.join('\n\n') } }),
  )
}

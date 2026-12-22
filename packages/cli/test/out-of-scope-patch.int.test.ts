import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WorkingCopy } from '@bernard/orchestrator/ports'
import { describe, expect, it } from 'vitest'
import { git, localRunner, project, step, worktree } from './helpers/local-project.ts'

const HANDOFF_DIR = 'docs/features/invoices/.pipeline/01/implement-1'
const request = step({ handoffDir: HANDOFF_DIR })

async function ticketWorkingCopy(): Promise<{ workingCopy: WorkingCopy; work: string; checkpoint: string }> {
  const root = project()
  const { workingCopy } = await localRunner(root).ready
  if (workingCopy === undefined) {
    throw new Error('the local runner has a working copy')
  }
  const checkpoint = await workingCopy.checkpoint(request)
  return { workingCopy, work: worktree(root, request.ticket), checkpoint }
}

describe('the patch of the changes a step wrote outside its write scope', { timeout: 60_000 }, () => {
  it('fails to put back an attempt whose patch is missing, rather than putting nothing back', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    writeFileSync(join(work, 'README.md'), 'changed\n')
    await workingCopy.saveOutside(request, { checkpoint, paths: ['README.md'] })
    await workingCopy.restore(request, { checkpoint, paths: ['README.md'] })
    rmSync(join(work, HANDOFF_DIR, 'out-of-scope.patch'))

    await expect(workingCopy.applyPatch(request, { paths: ['README.md'], check: true })).rejects.toThrow('no patch at')
  })

  it('saves an empty patch when every file is binary, and puts nothing back from it', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    writeFileSync(join(work, 'logo.png'), Buffer.from([0, 1, 2, 0]))

    expect(await workingCopy.saveOutside(request, { checkpoint, paths: ['logo.png'] })).toEqual(['logo.png'])
    await workingCopy.restore(request, { checkpoint, paths: ['logo.png'] })

    expect(readFileSync(join(work, HANDOFF_DIR, 'out-of-scope.patch'), 'utf8')).toBe('')
    await workingCopy.applyPatch(request, { paths: ['logo.png'], check: false })
    expect(existsSync(join(work, 'logo.png'))).toBe(false)
  })

  it.each(['café.txt', 'a"b.txt', 'a\\b.txt', 'a\tb\nc.txt'])(
    'restores %j, new or held by the checkpoint, and puts it back from its patch',
    async (name) => {
      const { workingCopy, work } = await ticketWorkingCopy()
      const [held, added] = [`held/${name}`, `new/${name}`]
      mkdirSync(join(work, 'held'))
      mkdirSync(join(work, 'new'))
      writeFileSync(join(work, held), 'before\n')
      const checkpoint = await workingCopy.checkpoint(request)
      writeFileSync(join(work, held), 'after\n')
      writeFileSync(join(work, added), 'added\n')

      const paths = await workingCopy.changedSince(request, { checkpoint })
      const notKept = await workingCopy.saveOutside(request, { checkpoint, paths })
      await workingCopy.restore(request, { checkpoint, paths })

      expect(readFileSync(join(work, held), 'utf8')).toBe('before\n')
      expect(existsSync(join(work, added))).toBe(false)
      expect(paths).toEqual([held, added])
      expect(notKept).toEqual([])
      await workingCopy.applyPatch(request, { paths, check: true })
      await workingCopy.applyPatch(request, { paths, check: false })
      expect(readFileSync(join(work, held), 'utf8')).toBe('after\n')
      expect(readFileSync(join(work, added), 'utf8')).toBe('added\n')
    },
  )

  it('runs nothing of a file name that holds the lines of a script', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    const name = 'a\nBERNARD_GIT_SCRIPT_EOF\ntouch injected #'
    writeFileSync(join(work, name), 'added\n')

    const paths = await workingCopy.changedSince(request, { checkpoint })
    await workingCopy.saveOutside(request, { checkpoint, paths }).catch(() => undefined)
    await workingCopy.restore(request, { checkpoint, paths }).catch(() => undefined)

    expect(existsSync(join(work, 'injected'))).toBe(false)
    expect(existsSync(join(work, name))).toBe(false)
  })

  it.each(['[a].txt', '*.txt', ':!b.txt'])(
    'restores %s and no other file its name matches as a pattern',
    async (name) => {
      const { workingCopy, work } = await ticketWorkingCopy()
      writeFileSync(join(work, name), 'before\n')
      writeFileSync(join(work, 'a.txt'), 'before\n')
      const checkpoint = await workingCopy.checkpoint(request)
      writeFileSync(join(work, name), 'after\n')
      writeFileSync(join(work, 'a.txt'), 'in scope\n')

      await workingCopy.saveOutside(request, { checkpoint, paths: [name] })
      await workingCopy.restore(request, { checkpoint, paths: [name] })

      expect(readFileSync(join(work, name), 'utf8')).toBe('before\n')
      expect(readFileSync(join(work, 'a.txt'), 'utf8')).toBe('in scope\n')
      expect(readFileSync(join(work, HANDOFF_DIR, 'out-of-scope.patch'), 'utf8')).not.toContain('in scope')
    },
  )

  it.each([
    ['the line that separates two diffs', '\n@@@@ path\n@@@@ path\n'],
    ['the line git prints for a binary file', 'x\rBinary files a and b differ\n'],
  ])('tells a text file from a binary one when its content holds %s', async (_, content) => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    writeFileSync(join(work, 'a.txt'), content)
    writeFileSync(join(work, 'b.png'), Buffer.from([0, 1, 2, 0]))
    writeFileSync(join(work, 'c.txt'), 'added\n')

    const paths = ['a.txt', 'b.png', 'c.txt']
    expect(await workingCopy.saveOutside(request, { checkpoint, paths })).toEqual(['b.png'])
  })

  it('saves a patch git can apply when the project shows its diffs with another tool', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    git(work, 'config', 'diff.external', 'echo')
    git(work, 'config', 'color.ui', 'always')
    writeFileSync(join(work, 'README.md'), 'changed\n')

    await workingCopy.saveOutside(request, { checkpoint, paths: ['README.md'] })
    await workingCopy.restore(request, { checkpoint, paths: ['README.md'] })
    await workingCopy.applyPatch(request, { paths: ['README.md'], check: false })

    expect(readFileSync(join(work, 'README.md'), 'utf8')).toBe('changed\n')
  })

  it('refuses a file whose name holds a secret, without naming it', async () => {
    const { workingCopy, work, checkpoint } = await ticketWorkingCopy()
    const name = `ghp_${'a'.repeat(36)}.txt`
    writeFileSync(join(work, name), 'added\n')

    await expect(workingCopy.saveOutside(request, { checkpoint, paths: [name] })).rejects.toThrow(
      /^\[file name\] matches the rule github-key$/,
    )
  })
})

import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import type { WorkingCopy } from '@bernard/orchestrator/ports'
import { describe, expect, it } from 'vitest'
import { localRunner, project, step, worktree } from './helpers/local-project.ts'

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
})

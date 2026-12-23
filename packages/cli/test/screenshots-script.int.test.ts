import { execFileSync, spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it, onTestFinished } from 'vitest'
import { gitDir } from './helpers/git.ts'
import { testEnv } from './helpers/test-env.ts'

const SCREENSHOTS = join(import.meta.dirname, '../../../.factory/scripts/screenshots')
const REAL_GIT = join(gitDir, 'git')
const BRANCH = 'assets/invoices'
const COMMIT = 'chore(assets): screenshots of 02 of invoices'
const handoffDirOf = (ticket: string) => `docs/features/invoices/.pipeline/${ticket}/screenshots-1`

const GIT_WRAPPER = `#!/bin/sh
case " $* " in
  *" push "*)
    races=$(cat "$RACES" 2>/dev/null || echo 0)
    if [ "$races" -gt 0 ]; then
      echo $((races - 1)) > "$RACES"
      mkdir -p "$RIVAL/03" && echo "race $races" > "$RIVAL/03/rival.png"
      "$REAL_GIT" -C "$RIVAL" add -A
      "$REAL_GIT" -C "$RIVAL" -c user.name=Rival -c user.email=rival@example.com commit -q -m rival
      "$REAL_GIT" -C "$RIVAL" push -q origin HEAD:refs/heads/${BRANCH} >/dev/null 2>&1
    fi
    ;;
esac
exec "$REAL_GIT" "$@"
`

function project() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'screenshots-')))
  onTestFinished(() => rmSync(root, { recursive: true, force: true }))
  const git = (...args: string[]) => execFileSync(REAL_GIT, args, { encoding: 'utf8', env: gitEnv(root) }).trim()
  const origin = join(root, 'origin.git')
  const cwd = join(root, 'work')
  const rival = join(root, 'rival')
  git('init', '-q', '--bare', '-b', 'main', origin)
  git('init', '-q', '-b', 'main', cwd)
  git('-C', cwd, 'config', 'user.name', 'Bernard the taktician')
  git('-C', cwd, 'config', 'user.email', 'bernard@example.com')
  writeFileSync(join(cwd, 'README.md'), '# invoices\n')
  git('-C', cwd, 'add', '-A')
  git('-C', cwd, 'commit', '-q', '-m', 'initial')
  git('-C', cwd, 'remote', 'add', 'origin', origin)
  git('-C', cwd, 'push', '-q', 'origin', 'main')
  git('init', '-q', rival)
  git('-C', rival, 'remote', 'add', 'origin', origin)
  const bin = join(root, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'git'), GIT_WRAPPER)
  chmodSync(join(bin, 'git'), 0o755)
  return { root, cwd, origin, rival, bin, git }
}

type Project = ReturnType<typeof project>

function gitEnv(root: string) {
  return { PATH: dirname(REAL_GIT), HOME: root, GIT_CONFIG_NOSYSTEM: '1' }
}

function uiReview(p: Project, { ticket = '02', review, shots }: { ticket?: string; review: string; shots: string[] }) {
  const dir = join(p.cwd, dirname(handoffDirOf(ticket)), review)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'handoff.json'), JSON.stringify({ shots, screenshots: shots.map(png), findings: [] }))
}

const png = (shot: string) => `tmp/ui-review/${shot}.png`

function shoot(p: Project, pngs: Record<string, string>) {
  mkdirSync(join(p.cwd, 'tmp/ui-review'), { recursive: true })
  for (const [shot, content] of Object.entries(pngs)) {
    writeFileSync(join(p.cwd, png(shot)), content)
  }
}

function screenshots(
  p: Project,
  {
    ticket = '02',
    races = 0,
    handoffDir: named = handoffDirOf(ticket),
  }: { ticket?: string; races?: number; handoffDir?: string | null } = {},
) {
  const handoffDir = handoffDirOf(ticket)
  mkdirSync(join(p.cwd, handoffDir), { recursive: true })
  const request = join(p.root, 'request.json')
  writeFileSync(request, JSON.stringify({ feature: 'invoices', ticket, step: 'screenshots', handoffDir: named }))
  const racesFile = join(p.root, 'races')
  writeFileSync(racesFile, `${races}\n`)
  const { status, stderr } = spawnSync(process.execPath, [SCREENSHOTS], {
    cwd: p.cwd,
    encoding: 'utf8',
    env: {
      ...gitEnv(p.root),
      ...testEnv({ fakes: [p.bin] }),
      REAL_GIT,
      RIVAL: p.rival,
      RACES: racesFile,
      BERNARD_REQUEST: request,
      BERNARD_HANDOFF_DIR: join(p.cwd, handoffDir),
    },
  })
  const resultFile = join(p.cwd, handoffDir, 'result.json')
  const result = existsSync(resultFile) ? JSON.parse(readFileSync(resultFile, 'utf8')) : undefined
  return { status, stderr, result }
}

const filesOnAssets = (p: Project) => p.git('--git-dir', p.origin, 'ls-tree', '-r', '--name-only', BRANCH).split('\n')
const fileOnAssets = (p: Project, file: string) => p.git('--git-dir', p.origin, 'show', `${BRANCH}:${file}`)
const commitsOnAssets = (p: Project) => p.git('--git-dir', p.origin, 'log', '--format=%s', BRANCH).split('\n')
const assetsExists = (p: Project) => p.git('--git-dir', p.origin, 'branch', '--list', BRANCH) !== ''

describe('the screenshots script', () => {
  it('creates assets/<feature> on its first push, with the PNGs of the ticket in its folder', () => {
    const p = project()
    shoot(p, { home: 'home pixels', invoice: 'invoice pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home', 'invoice'] })

    const { status, result } = screenshots(p)

    expect(status).toBe(0)
    expect(result).toEqual({ handoff: { branch: BRANCH, folder: '02', files: ['02/home.png', '02/invoice.png'] } })
    expect(filesOnAssets(p)).toEqual(['02/home.png', '02/invoice.png'])
    expect(fileOnAssets(p, '02/home.png')).toBe('home pixels')
    expect(commitsOnAssets(p)).toEqual([COMMIT])
    expect(p.git('--git-dir', p.origin, 'log', '-1', '--format=%an <%ae>', BRANCH)).toBe(
      'Bernard the taktician <bernard@example.com>',
    )
    expect(p.git('--git-dir', p.origin, 'rev-list', '--max-parents=0', BRANCH)).toBe(
      p.git('--git-dir', p.origin, 'rev-parse', BRANCH),
    )
  })

  it('keeps the folder of another ticket when a second ticket pushes', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    uiReview(p, { ticket: '02', review: 'ui-review-1', shots: ['home'] })
    screenshots(p, { ticket: '02' })
    shoot(p, { settings: 'settings pixels' })
    uiReview(p, { ticket: '03', review: 'ui-review-1', shots: ['settings'] })

    const { status } = screenshots(p, { ticket: '03' })

    expect(status).toBe(0)
    expect(filesOnAssets(p)).toEqual(['02/home.png', '03/settings.png'])
    expect(commitsOnAssets(p)).toEqual(['chore(assets): screenshots of 03 of invoices', COMMIT])
  })

  it('replaces the folder of a rerun ticket whole, dropping a stale screenshot', () => {
    const p = project()
    shoot(p, { home: 'old home', stale: 'stale pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home', 'stale'] })
    screenshots(p)
    shoot(p, { home: 'new home' })
    uiReview(p, { review: 'ui-review-2', shots: ['home'] })

    const { status } = screenshots(p)

    expect(status).toBe(0)
    expect(filesOnAssets(p)).toEqual(['02/home.png'])
    expect(fileOnAssets(p, '02/home.png')).toBe('new home')
    expect(commitsOnAssets(p)).toEqual([COMMIT, COMMIT])
  })

  it('passes without a new commit when a rerun ticket’s screenshots are unchanged', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home'] })
    screenshots(p)

    const { status, result } = screenshots(p)

    expect(status).toBe(0)
    expect(result.handoff.files).toEqual(['02/home.png'])
    expect(commitsOnAssets(p)).toEqual([COMMIT])
  })

  it('pushes nothing and passes when the review lists no screenshot', () => {
    const p = project()
    uiReview(p, { review: 'ui-review-1', shots: [] })

    const { status, result } = screenshots(p)

    expect(status).toBe(0)
    expect(result).toEqual({ handoff: { branch: BRANCH, folder: '02', files: [] } })
    expect(assetsExists(p)).toBe(false)
  })

  it('fails with screenshots-missing on a listed PNG that does not exist, and pushes nothing', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home', 'invoice'] })

    const { status, result } = screenshots(p)

    expect(status).toBe(1)
    expect(result).toEqual({
      failureClass: 'screenshots-missing',
      error: `${join(p.cwd, 'docs/features/invoices/.pipeline/02/ui-review-1/handoff.json')} lists screenshots that do not exist: tmp/ui-review/invoice.png`,
    })
    expect(assetsExists(p)).toBe(false)
  })

  it('pushes the screenshots of the latest ui-review, never those of a stale lower attempt', () => {
    const p = project()
    shoot(p, { stale: 'stale pixels', latest: 'latest pixels' })
    uiReview(p, { review: 'ui-review-2', shots: ['stale'] })
    uiReview(p, { review: 'ui-review-10', shots: ['latest'] })

    const { status } = screenshots(p)

    expect(status).toBe(0)
    expect(filesOnAssets(p)).toEqual(['02/latest.png'])
  })

  it('fails with screenshots-missing when no ui-review ran', () => {
    const p = project()

    const { status, result } = screenshots(p)

    expect(status).toBe(1)
    expect(result).toEqual({
      failureClass: 'screenshots-missing',
      error: `no ui-review-<n> directory next to screenshots-1 in ${join(p.cwd, 'docs/features/invoices/.pipeline/02')}`,
    })
  })

  it('fails with screenshots-missing on a ui-review directory that holds no handoff', () => {
    const p = project()
    mkdirSync(join(p.cwd, 'docs/features/invoices/.pipeline/02/ui-review-1'), { recursive: true })

    const { status, result } = screenshots(p)

    expect(status).toBe(1)
    expect(result.failureClass).toBe('screenshots-missing')
    expect(result.error).toMatch(/ui-review-1\/handoff\.json does not exist$/)
  })

  it('fails with screenshots-missing on a ui-review handoff that is not JSON', () => {
    const p = project()
    const dir = join(p.cwd, 'docs/features/invoices/.pipeline/02/ui-review-1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'handoff.json'), '{ "screenshots": [')

    const { status, result } = screenshots(p)

    expect(status).toBe(1)
    expect(result.failureClass).toBe('screenshots-missing')
    expect(result.error).toMatch(/ui-review-1\/handoff\.json is not JSON: /)
  })

  it('fails with screenshots-missing on a ui-review handoff whose screenshots are not PNG paths', () => {
    const p = project()
    const dir = join(p.cwd, 'docs/features/invoices/.pipeline/02/ui-review-1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'handoff.json'), JSON.stringify({ screenshots: ['README.md'] }))

    const { status, result } = screenshots(p)

    expect(status).toBe(1)
    expect(result.failureClass).toBe('screenshots-missing')
    expect(result.error).toMatch(
      /ui-review-1\/handoff\.json has no valid `screenshots`: an array of paths to PNG files$/,
    )
    expect(assetsExists(p)).toBe(false)
  })

  it('removes the folder of a rerun ticket whose review lists no screenshot any more', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home'] })
    screenshots(p)
    shoot(p, { other: 'other pixels' })
    uiReview(p, { ticket: '03', review: 'ui-review-1', shots: ['other'] })
    screenshots(p, { ticket: '03' })
    uiReview(p, { review: 'ui-review-2', shots: [] })

    const { status, result } = screenshots(p)

    expect(status).toBe(0)
    expect(result).toEqual({ handoff: { branch: BRANCH, folder: '02', files: [] } })
    expect(filesOnAssets(p)).toEqual(['03/other.png'])
  })

  it('passes without a commit when no screenshot is listed for a ticket the branch does not hold', () => {
    const p = project()
    shoot(p, { other: 'other pixels' })
    uiReview(p, { ticket: '03', review: 'ui-review-1', shots: ['other'] })
    screenshots(p, { ticket: '03' })
    uiReview(p, { review: 'ui-review-1', shots: [] })

    const { status } = screenshots(p)

    expect(status).toBe(0)
    expect(filesOnAssets(p)).toEqual(['03/other.png'])
    expect(commitsOnAssets(p)).toEqual(['chore(assets): screenshots of 03 of invoices'])
  })

  it('fails with screenshots-missing on two listed screenshots of the same name', () => {
    const p = project()
    mkdirSync(join(p.cwd, 'tmp/ui-review/desktop'), { recursive: true })
    mkdirSync(join(p.cwd, 'tmp/ui-review/mobile'), { recursive: true })
    writeFileSync(join(p.cwd, 'tmp/ui-review/desktop/home.png'), 'desktop pixels')
    writeFileSync(join(p.cwd, 'tmp/ui-review/mobile/home.png'), 'mobile pixels')
    const dir = join(p.cwd, 'docs/features/invoices/.pipeline/02/ui-review-1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'handoff.json'),
      JSON.stringify({ screenshots: ['tmp/ui-review/desktop/home.png', 'tmp/ui-review/mobile/home.png'] }),
    )

    const { status, result } = screenshots(p)

    expect(status).toBe(1)
    expect(result).toEqual({
      failureClass: 'screenshots-missing',
      error: `${join(dir, 'handoff.json')} lists several screenshots named home.png`,
    })
    expect(assetsExists(p)).toBe(false)
  })

  it('pushes a screenshot listed by an absolute path', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    const dir = join(p.cwd, 'docs/features/invoices/.pipeline/02/ui-review-1')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'handoff.json'), JSON.stringify({ screenshots: [join(p.cwd, png('home'))] }))

    const { status, result } = screenshots(p)

    expect(status).toBe(0)
    expect(result.handoff.files).toEqual(['02/home.png'])
    expect(fileOnAssets(p, '02/home.png')).toBe('home pixels')
  })

  it('fails with screenshots-missing on a request that names no handoff directory', () => {
    const p = project()

    const { status, result } = screenshots(p, { handoffDir: null })

    expect(status).toBe(1)
    expect(result).toEqual({ failureClass: 'screenshots-missing', error: 'the request names no handoffDir' })
    expect(assetsExists(p)).toBe(false)
  })

  it('fails with git-failed when the working copy has no origin remote', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home'] })
    p.git('-C', p.cwd, 'remote', 'remove', 'origin')

    const { status, result } = screenshots(p)

    expect(status).toBe(1)
    expect(result.failureClass).toBe('git-failed')
    expect(result.error).toMatch(/^git remote get-url origin failed: /)
  })

  it('retries a rejected push once on top of what the other push landed', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home'] })

    const { status, result } = screenshots(p, { races: 1 })

    expect(status).toBe(0)
    expect(result.handoff.files).toEqual(['02/home.png'])
    expect(filesOnAssets(p)).toEqual(['02/home.png', '03/rival.png'])
    expect(commitsOnAssets(p)).toEqual([COMMIT, 'rival'])
  })

  it('fails with push-rejected when the retried push is rejected too', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home'] })

    const { status, result } = screenshots(p, { races: 2 })

    expect(status).toBe(1)
    expect(result.failureClass).toBe('push-rejected')
    expect(result.error).toMatch(/^the push to assets\/invoices was rejected twice: /)
    expect(filesOnAssets(p)).toEqual(['03/rival.png'])
  })

  it('writes the branch through a temp clone, leaving the working copy’s branch and files untouched', () => {
    const p = project()
    shoot(p, { home: 'home pixels' })
    uiReview(p, { review: 'ui-review-1', shots: ['home'] })
    const head = p.git('-C', p.cwd, 'rev-parse', 'HEAD')

    const { status } = screenshots(p)

    expect(status).toBe(0)
    expect(filesOnAssets(p)).toEqual(['02/home.png'])
    expect(p.git('-C', p.cwd, 'branch', '--format=%(refname:short)')).toBe('main')
    expect(p.git('-C', p.cwd, 'rev-parse', 'HEAD')).toBe(head)
    expect(p.git('-C', p.cwd, 'status', '--porcelain', '--untracked-files=all')).toBe(
      [
        '?? docs/features/invoices/.pipeline/02/screenshots-1/result.json',
        '?? docs/features/invoices/.pipeline/02/ui-review-1/handoff.json',
        '?? tmp/ui-review/home.png',
      ].join('\n'),
    )
    expect(p.git('-C', p.cwd, 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/main\nrefs/remotes/origin/main')
  })
})

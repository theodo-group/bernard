import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { readTar } from './tar.ts'

const bsdtar = execFileSync('tar', ['--version']).toString().startsWith('bsdtar')

const archiveOf = (
  files: Record<string, string>,
  { format, roots }: { format?: 'gnu' | 'pax' | 'ustar'; roots?: string[] } = {},
) => {
  const dir = mkdtempSync(join(tmpdir(), 'bernard-tar-'))
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true })
    writeFileSync(join(dir, path), content)
  }
  const options = [
    ...(bsdtar ? ['--no-mac-metadata'] : []),
    ...(format === undefined ? [] : [`--format=${format === 'gnu' && bsdtar ? 'gnutar' : format}`]),
  ]
  return execFileSync('tar', ['-c', ...options, '-C', dir, '--', ...(roots ?? Object.keys(files))], {
    maxBuffer: 1 << 24,
  })
}

const paxArchiveOf = (record: string) => {
  const header = Buffer.alloc(512)
  header.write('PaxHeader/a', 0)
  header.write(`${Buffer.byteLength(record).toString(8).padStart(11, '0')}\0`, 124)
  header.write('x', 156)
  const data = Buffer.alloc(512)
  data.write(record)
  return Buffer.concat([header, data, Buffer.alloc(1024)])
}

describe('readTar', () => {
  it('reads the regular files of an archive, not its folders', () => {
    const files = readTar(archiveOf({ 'a/b.txt': 'one', 'a/c.txt': 'x'.repeat(1000) }, { roots: ['a'] }))

    expect(
      files.toSorted((a, b) => a.path.localeCompare(b.path)).map(({ path, content }) => [path, content.toString()]),
    ).toEqual([
      ['a/b.txt', 'one'],
      ['a/c.txt', 'x'.repeat(1000)],
    ])
  })

  it('reads a file with no content', () => {
    expect(readTar(archiveOf({ 'a/empty.txt': '' })).map(({ path, content }) => [path, content.length])).toEqual([
      ['a/empty.txt', 0],
    ])
  })

  it.each([['gnu'], ['pax'], ['ustar']] as const)('reads a path of 150 characters in the %s format', (format) => {
    const path = `${'d'.repeat(70)}/${'e'.repeat(70)}/f.txt`

    const files = readTar(archiveOf({ [path]: 'long' }, { format }))

    expect(files.map((file) => [file.path, file.content.toString()])).toEqual([[path, 'long']])
  })

  it('reads the name of a file that follows a long one as its own', () => {
    const long = `${'d'.repeat(120)}.txt`

    expect(readTar(archiveOf({ [long]: '1', 'short.txt': '2' }, { format: 'gnu' })).map(({ path }) => path)).toEqual([
      long,
      'short.txt',
    ])
  })

  it('reads an empty archive as no file', () => {
    expect(readTar(Buffer.alloc(0))).toEqual([])
    expect(readTar(Buffer.alloc(1024))).toEqual([])
  })

  it.each([
    ['shorter than its length field', '1 path=a\n'],
    ['with no length', 'path=a\n'],
  ])('refuses a pax header with a record %s', (_, record) => {
    expect(() => readTar(paxArchiveOf(record))).toThrow('a pax header of the archive has a record of a wrong length')
  })

  it('strips the leading ./ of a path', () => {
    expect(readTar(archiveOf({ 'a.txt': 'x' }, { roots: ['./a.txt'] })).map(({ path }) => path)).toEqual(['a.txt'])
  })
})

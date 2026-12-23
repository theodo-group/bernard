import { describe, expect, it } from 'vitest'
import { readTar } from './tar.ts'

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
})

import { describe, expect, it } from 'vitest'
import { lines } from './lines.ts'

describe('the lines of a session’s stream', () => {
  const collect = () => {
    const written: string[] = []
    return { written, write: lines((line) => written.push(line)) }
  }

  it('writes a line once a later chunk finishes it, and the unfinished last one at the end', () => {
    const { written, write } = collect()
    write('{"n":1}\n{"n"')
    expect(written).toEqual(['{"n":1}'])
    write(':2}\n{"n":3}')
    expect(written).toEqual(['{"n":1}', '{"n":2}'])
    write()
    expect(written).toEqual(['{"n":1}', '{"n":2}', '{"n":3}'])
  })

  it('keeps a character whole when two polls cut it in two', () => {
    const { written, write } = collect()
    const bytes = Buffer.from('café\n')
    write(bytes.subarray(0, 4))
    write(bytes.subarray(4))
    expect(written).toEqual(['café'])
  })
})

import { StringDecoder } from 'node:string_decoder'

/**
 * Writes each whole line of a stream of chunks, keeping the end of a line until the chunk that finishes it, and the
 * bytes of a character a chunk cuts until the next one. Called without a chunk, once the stream ended, it writes the
 * last line even unfinished.
 */
export function lines(write: (line: string) => void): (chunk?: string | Buffer) => void {
  const decoder = new StringDecoder('utf8')
  let partial = ''
  return (chunk) => {
    if (chunk === undefined) {
      const last = partial + decoder.end()
      if (last) {
        write(last)
      }
      partial = ''
      return
    }
    const split = (partial + (typeof chunk === 'string' ? chunk : decoder.write(chunk))).split('\n')
    partial = split.pop() ?? ''
    for (const line of split) {
      write(line)
    }
  }
}

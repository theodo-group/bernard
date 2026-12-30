import { aroundAll, aroundEach } from 'vitest'
import { withSignal } from '#testing/waits.ts'

aroundEach((runTest, { signal }) => withSignal(signal, runTest))

// WARNING: vitest gives a hook no signal: a wait one leaves behind ends with the file, whose error then says what it was for.
aroundAll(async (runFile) => {
  const file = new AbortController()
  await withSignal(file.signal, runFile)
  const left = new Error('A hook of this file was left waiting.')
  const { message } = left
  file.abort(left)
  if (left.message !== message) {
    throw left
  }
})

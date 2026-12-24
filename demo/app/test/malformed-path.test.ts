import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { freshDatabase, startApi } from './support.ts'

describe('a path with a malformed percent-encoding', async () => {
  const db = await freshDatabase()
  const api = await startApi(db)

  it('answers 400, not 500', async () => {
    const response = await fetch(`${api}/employees/%E0%A4%A`)
    assert.equal(response.status, 400)
  })
})

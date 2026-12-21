import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createEmployee } from '../src/employees/repository.ts'
import { freshDatabase, startApi } from './support.ts'

describe('GET /employees/:id', async () => {
  const db = await freshDatabase()
  const api = await startApi(db)
  const ada = await createEmployee(db, { name: 'Ada Lovelace', email: 'ada@example.com' })

  it('returns the employee', async () => {
    const response = await fetch(`${api}/employees/${ada.id}`)
    assert.equal(response.status, 200)
    assert.deepEqual(await response.json(), ada)
  })

  it('answers 404 for an unknown employee', async () => {
    const response = await fetch(`${api}/employees/9999`)
    assert.equal(response.status, 404)
  })

  it('answers 400 for an id that is not a positive integer', async () => {
    const response = await fetch(`${api}/employees/abc`)
    assert.equal(response.status, 400)
  })
})

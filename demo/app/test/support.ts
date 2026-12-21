import { after } from 'node:test'
import { connect, type Db } from '../src/db.ts'
import { migrate } from '../src/migrate.ts'
import { createServer } from '../src/server.ts'

/** A migrated database with no data, shared by the tests of one file. Test files run one at a time. */
export async function freshDatabase(): Promise<Db> {
  const db = connect()
  await db.query('drop schema public cascade; create schema public')
  await migrate(db)
  after(() => db.end())
  return db
}

/** The API on a free port, closed after the file's tests. */
export async function startApi(db: Db): Promise<string> {
  const server = createServer(db)
  await new Promise<void>((resolve) => server.listen(0, resolve))
  after(() => new Promise<void>((resolve) => server.close(() => resolve())))
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('the API listens on no port')
  }
  return `http://localhost:${address.port}`
}

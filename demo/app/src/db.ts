import pg from 'pg'

export type Db = pg.Pool

/** The application's connection pool, on `DATABASE_URL`. */
export function connect(url = process.env.DATABASE_URL): Db {
  if (!url) {
    throw new Error('DATABASE_URL is not set')
  }
  return new pg.Pool({ connectionString: url })
}
